/**
 * Extend the base ActiveEffect class to implement system-specific logic.
 */
export default class ActiveEffect5e extends ActiveEffect {

  /**
   * Is this active effect currently suppressed?
   * @type {boolean}
   */
  isSuppressed = false;

  /* --------------------------------------------- */

  /** @inheritdoc */
  prepareDerivedData() {
    super.prepareDerivedData();
    this.durationRests = ActiveEffect5e.getRestDuration(this);
    this.durationRestsTiming = ActiveEffect5e.getRestTiming(this);
    this.durationDisplay = ActiveEffect5e.getDurationDisplay(this);
  }

  /* --------------------------------------------- */

  /** @inheritdoc */
  apply(actor, change) {
    if ( this.isSuppressed ) return null;
    if ( change.key.startsWith("flags.dnd5e.") ) change = this._prepareFlagChange(actor, change);
    return super.apply(actor, change);
  }

  /* -------------------------------------------- */

  /** @inheritdoc */
  _applyAdd(actor, change, current, delta, changes) {
    if ( current instanceof Set ) {
      if ( Array.isArray(delta) ) delta.forEach(item => current.add(item));
      else current.add(delta);
      return;
    }
    super._applyAdd(actor, change, current, delta, changes);
  }

  /* -------------------------------------------- */

  /** @inheritdoc */
  _applyOverride(actor, change, current, delta, changes) {
    if ( current instanceof Set ) {
      current.clear();
      if ( Array.isArray(delta) ) delta.forEach(item => current.add(item));
      else current.add(delta);
      return;
    }
    return super._applyOverride(actor, change, current, delta, changes);
  }

  /* --------------------------------------------- */

  /** @inheritdoc */
  _applyUpgrade(actor, change, current, delta, changes) {
    if ( current === null ) return this._applyOverride(actor, change, current, delta, changes);
    return super._applyUpgrade(actor, change, current, delta, changes);
  }

  /* --------------------------------------------- */

  /**
   * Transform the data type of the change to match the type expected for flags.
   * @param {Actor5e} actor            The Actor to whom this effect should be applied.
   * @param {EffectChangeData} change  The change being applied.
   * @returns {EffectChangeData}       The change with altered types if necessary.
   */
  _prepareFlagChange(actor, change) {
    const { key, value } = change;
    const data = CONFIG.DND5E.characterFlags[key.replace("flags.dnd5e.", "")];
    if ( !data ) return change;

    // Set flag to initial value if it isn't present
    const current = foundry.utils.getProperty(actor, key) ?? null;
    if ( current === null ) {
      let initialValue = null;
      if ( data.placeholder ) initialValue = data.placeholder;
      else if ( data.type === Boolean ) initialValue = false;
      else if ( data.type === Number ) initialValue = 0;
      foundry.utils.setProperty(actor, key, initialValue);
    }

    // Coerce change data into the correct type
    if ( data.type === Boolean ) {
      if ( value === "false" ) change.value = false;
      else change.value = Boolean(value);
    }
    return change;
  }

  /* --------------------------------------------- */

  /**
   * Determine whether this Active Effect is suppressed or not.
   */
  determineSuppression() {
    this.isSuppressed = false;
    if ( this.disabled || (this.parent.documentName !== "Actor") || !this.origin ) return;
    // Deliberately avoiding using fromUuidSync here, see: https://github.com/foundryvtt/dnd5e/pull/1980
    const parsed = game.dnd5e.isV10 ? _parseUuid(this.origin) : parseUuid(this.origin);
    if ( !parsed ) return;
    const { collection, documentId: parentId, embedded } = parsed;
    let item;
    // Case 1: This is a linked or sidebar actor
    if ( collection === game.actors ) {
      const [documentType, documentId] = embedded;
      if ( (parentId !== this.parent.id) || (documentType !== "Item") ) return;
      item = this.parent.items.get(documentId);
    }
    // Case 2: This is a synthetic actor on the scene
    else if ( collection === game.scenes ) {
      if ( embedded.length > 4 ) embedded.splice(2, 2);
      const [, documentId, syntheticItem, syntheticItemId] = embedded;
      if ( (documentId !== this.parent.token?.id) || (syntheticItem !== "Item") ) return;
      item = this.parent.items.get(syntheticItemId);
    }
    if ( !item ) return;
    this.isSuppressed = item.areEffectsSuppressed;
  }

  /* --------------------------------------------- */
  /*  Rest-Based Duration                         */
  /* --------------------------------------------- */

  /**
   * Read the configured rest-based duration from an effect's flags.
   *
   * PURPOSE: Allow an effect to last a number of rests before being disabled. The value is stored
   * in `flags.dnd5e.durationRests` so no document schema change or migration is required.
   *
   * WHY NEEDED: Core effect durations (seconds/rounds/turns) are tied to world time and combat, not
   * to rests. This provides a rest-based lifetime for effects that should expire as the party rests.
   *
   * Invalid input is treated as "no limit" (negative numbers, whitespace, non-numeric strings), and
   * fractional values are floored because a rest is an indivisible unit. An explicit 0 is kept and
   * means the effect is already expired.
   * @param {ActiveEffect5e} effect  The effect to read.
   * @returns {number|null}          Rests remaining, or `null` when the effect has no rest limit.
   */
  static getRestDuration(effect) {
    const raw = effect.flags?.dnd5e?.durationRests;
    if ( (raw === undefined) || (raw === null) ) return null;
    if ( (typeof raw === "string") && (raw.trim() === "") ) return null;
    const value = Number(raw);
    if ( !Number.isFinite(value) || (value < 0) ) return null;
    return Math.floor(value);
  }

  /* --------------------------------------------- */

  /**
   * Read the effect's rest-based end timing from its flags.
   * @param {ActiveEffect5e} effect  The effect to read.
   * @returns {"dawn"|"dusk"}        `"dawn"` when the effect is disabled by the rest that takes the
   *                                 counter to 0; `"dusk"` (the default when the flag is absent or
   *                                 invalid) when it survives that rest and is disabled by the next.
   */
  static getRestTiming(effect) {
    return effect.flags?.dnd5e?.durationRestsTiming === "dawn" ? "dawn" : "dusk";
  }

  /* --------------------------------------------- */

  /**
   * Build the duration label shown in the effects list.
   * @param {ActiveEffect5e} effect  The effect to describe.
   * @returns {string}               A label combining the core duration and the rest duration, always
   *                                 annotated with its Dawn/Dusk anchor.
   */
  static getDurationDisplay(effect) {
    const rests = ActiveEffect5e.getRestDuration(effect);
    const parts = [];
    if ( effect.duration?.label && (effect.duration.type !== "none") ) parts.push(effect.duration.label);
    if ( rests !== null ) {
      const key = rests === 1 ? "DND5E.EffectDurationRestsLabelOne" : "DND5E.EffectDurationRestsLabel";
      const timing = ActiveEffect5e.getRestTiming(effect);
      const shortKey = timing === "dawn" ? "DND5E.EffectDurationRestsDawnShort" : "DND5E.EffectDurationRestsDuskShort";
      parts.push(`${game.i18n.format(key, { count: rests })} (${game.i18n.localize(shortKey)})`);
    }
    if ( !parts.length ) parts.push(effect.duration?.label ?? "");
    return parts.join(" · ");
  }

  /* --------------------------------------------- */

  /**
   * Consume one rest of duration from every tracked effect on an actor.
   *
   * PURPOSE: Tick the custom rest-based duration of each effect after a short or long rest.
   * The counter is decremented once per rest. When it reaches 0, a dawn-anchored effect is disabled
   * by that same rest, while a dusk-anchored effect survives it for a grace day and is disabled by
   * the next rest (which begins at 0).
   *
   * WHY NEEDED: Effects that "end this day" should keep applying until the next rest, while effects
   * applied at dawn should not remain active for the day after their counter reaches 0.
   * @param {Actor5e} actor  The actor that completed a rest.
   * @returns {Promise<string[]>} The names of the effects that were disabled.
   */
  static async processRest(actor) {
    const updates = [];
    const expired = [];

    /**
     * Queue the update that disables an effect and empties its fields.
     * @param {ActiveEffect5e} effect  The effect to disable.
     */
    const disable = effect => {
      // The fields are emptied rather than stored as 0: the config input renders blank, and an
      // effect that is re-enabled later does not immediately expire again. The timing marker is
      // cleared together with the counter so no stale anchor remains on the disabled effect.
      updates.push({
        _id: effect.id,
        "flags.dnd5e.-=durationRests": null,
        "flags.dnd5e.-=durationRestsTiming": null,
        disabled: true
      });
      expired.push(effect.name);
    };

    for ( const effect of actor.effects ) {
      if ( effect.disabled ) continue;
      const timing = ActiveEffect5e.getRestTiming(effect);
      const raw = ActiveEffect5e.getRestDuration(effect);
      if ( raw === null ) continue;

      // The counter was already spent before this rest (a dusk grace tick, or a manual 0).
      if ( raw === 0 ) {
        disable(effect);
        continue;
      }

      const nextRaw = raw - 1;
      // At Dawn the counter reaching 0 ends the effect immediately. At Dusk the effect survives
      // that rest and is disabled by the next one, when the counter is already 0.
      if ( (timing === "dawn") && (nextRaw === 0) ) {
        disable(effect);
        continue;
      }

      updates.push({
        _id: effect.id,
        "flags.dnd5e.durationRests": nextRaw
      });
    }

    if ( !updates.length ) return expired;
    await actor.updateEmbeddedDocuments("ActiveEffect", updates);
    return expired;
  }

  /* --------------------------------------------- */

  /**
   * Manage Active Effect instances through the Actor Sheet via effect control buttons.
   * @param {MouseEvent} event      The left-click event on the effect control
   * @param {Actor5e|Item5e} owner  The owning document which manages this effect
   * @returns {Promise|null}        Promise that resolves when the changes are complete.
   */
  static onManageActiveEffect(event, owner) {
    event.preventDefault();
    const a = event.currentTarget;
    const li = a.closest("li");
    const effect = li.dataset.effectId ? owner.effects.get(li.dataset.effectId) : null;
    switch ( a.dataset.action ) {
      case "create":
        const isActor = owner instanceof Actor;
        return owner.createEmbeddedDocuments("ActiveEffect", [{
          label: isActor ? game.i18n.localize("DND5E.EffectNew") : owner.name,
          icon: isActor ? "icons/svg/aura.svg" : owner.img,
          origin: owner.uuid,
          disabled: li.dataset.effectType === "inactive"
        }]);
      case "edit":
        return effect.sheet.render(true);
      case "delete":
        return effect.deleteDialog();
      case "toggle":
        return effect.update({disabled: !effect.disabled});
    }
  }

  /* --------------------------------------------- */

  /**
   * Prepare the data structure for Active Effects which are currently applied to an Actor or Item.
   * @param {ActiveEffect5e[]} effects  The array of Active Effect instances to prepare sheet data for
   * @returns {object}                  Data for rendering
   */
  static prepareActiveEffectCategories(effects) {
    // Define effect header categories
    const categories = {
      temporary: {
        type: "temporary",
        label: game.i18n.localize("DND5E.EffectTemporary"),
        effects: []
      },
      passive: {
        type: "passive",
        label: game.i18n.localize("DND5E.EffectPassive"),
        effects: []
      },
      inactive: {
        type: "inactive",
        label: game.i18n.localize("DND5E.EffectInactive"),
        effects: []
      },
      suppressed: {
        type: "suppressed",
        label: game.i18n.localize("DND5E.EffectUnavailable"),
        effects: [],
        info: [game.i18n.localize("DND5E.EffectUnavailableInfo")]
      }
    };

    // Iterate over active effects, classifying them into categories
    for ( let e of effects ) {
      if ( game.dnd5e.isV10 ) e._getSourceName(); // Trigger a lookup for the source name
      if ( e.isSuppressed ) categories.suppressed.effects.push(e);
      else if ( e.disabled ) categories.inactive.effects.push(e);
      // Rest-limited effects carry a core duration of "none" but are still temporary, not passive.
      else if ( e.isTemporary || ActiveEffect5e.getRestDuration(e) !== null ) categories.temporary.effects.push(e);
      else categories.passive.effects.push(e);
    }
    categories.suppressed.hidden = !categories.suppressed.effects.length;
    return categories;
  }

  /* ~-~-~-~-~-~-~-~-~-~-~-~-~-~-~-~-~-~-~-~-~ */
  /*  Deprecations and Compatibility           */
  /* ~-~-~-~-~-~-~-~-~-~-~-~-~-~-~-~-~-~-~-~-~ */

  _initialize(options) {
    super._initialize(options);
    if ( game.release.generation < 11 ) {
      Object.defineProperty(this, "name", {
        get() {
          return this.label;
        },
        configurable: true,
        enumerable: false
      });
    }
  }
}
