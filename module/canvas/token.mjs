/**
 * Extend the base Token class to implement additional system-specific logic.
 *
 * Custom functionality:
 * - sortTokens(): Custom z-ordering for token draw order on the canvas. Standard Foundry uses
 *   a simple document ID or elevation-based sort. Sieg5e needs multi-criteria sorting because
 *   D&D 5e has meaningful vertical positioning: tokens at higher elevations should appear on top,
 *   smaller tokens (tiny creatures) need to be visible above larger ones, player characters must
 *   visually override NPCs for clarity during combat.
 *
 * - _drawHPBar(): Custom HP bar rendering that includes multiple layers — base HP color gradient,
 *   temporary HP (blue overlay), tempmax adjustments (purple for increases, dark red for decreases),
 *   and armor mastery hit points (gray). Standard Foundry only renders a single HP bar.
 *
 * - _onUpdate(): Tracks token movement timestamps in Token5e.lastMoved Map to support the
 *   "most recently moved on top" sort criterion. Without this, tokens that are moved would not
 *   visually update their z-order until the canvas re-renders via a separate trigger.
 *
 * - _draw() override: Moves the effects container from the Token (InterfaceCanvasGroup) to the
 *   TokenMesh (PrimaryCanvasGroup) so that effect icons and overlays respect the same z-ordering
 *   as the token texture itself. Without this, effects from "behind" tokens would appear on top
 *   of "front" tokens because the InterfaceCanvasGroup renders above the PrimaryCanvasGroup.
 */

/**
 * Whether a token z-order refresh is already queued for the next animation frame.
 * @type {boolean}
 */
let sortScheduled = false;

/**
 * Coalesce token re-sorts to at most one per animation frame.
 *
 * A canvas sort walks every object in the group, and a ruler move issues one position update per
 * segment per moved token, so sorting synchronously inside `Token5e#_onUpdate` produced a visible
 * hitch on scenes with many tokens. Deferring by a single frame is imperceptible.
 */
function scheduleTokenSort() {
  if ( sortScheduled ) return;
  sortScheduled = true;
  requestAnimationFrame(() => {
    sortScheduled = false;
    globalThis.canvas?.primary?.sortChildren();
    globalThis.canvas?.tokens?.objects?.sortChildren();
  });
}

export default class Token5e extends Token {

  /**
   * Track the last time each token was moved for sorting purposes.
   * @type {Map<string, number>}
   */
  static lastMoved = new Map();

  /**
   * Drop cached movement timestamps for tokens that no longer exist.
   *
   * PURPOSE: Keep `lastMoved` bounded to the tokens actually present on the active scene.
   *
   * WHY NEEDED: `lastMoved` is a static Map keyed by token ID with no eviction path, so entries
   * for deleted tokens — and tokens belonging to scenes that are no longer rendered — would
   * otherwise accumulate for the lifetime of the client. `sortTokens()` reads this map on every
   * token-vs-token comparison, so it is on the z-ordering hot path as well as a memory concern.
   */
  static pruneLastMoved() {
    const liveIds = new Set();
    for ( const token of (canvas?.scene?.tokens ?? []) ) liveIds.add(token.id);
    for ( const id of Token5e.lastMoved.keys() ) {
      if ( !liveIds.has(id) ) Token5e.lastMoved.delete(id);
    }
  }

  /** @inheritdoc */
  _drawBar(number, bar, data) {
    if ( data.attribute === "attributes.hp" ) return this._drawHPBar(number, bar, data);
    return super._drawBar(number, bar, data);
  }

  /* -------------------------------------------- */

  /** @inheritdoc */
  async _draw() {
    await super._draw();
    // Move effects container from Token (InterfaceCanvasGroup) to TokenMesh (PrimaryCanvasGroup)
    // so that effect icons and overlays respect the same z-ordering as the token texture.
    // Without this, effects from "behind" tokens appear on top of "front" tokens because
    // the InterfaceCanvasGroup renders above the PrimaryCanvasGroup.
    if ( this.effects && this.mesh ) {
      // Remove any existing effects container from the mesh to prevent duplication
      // when the token is redrawn (e.g., due to dimension or texture changes)
      if ( this.mesh._effectsContainer && this.mesh._effectsContainer !== this.effects ) {
        this.mesh.removeChild(this.mesh._effectsContainer);
        this.mesh._effectsContainer.destroy({children: true});
      }
      this.removeChild(this.effects);
      this.mesh.addChild(this.effects);
      this.mesh._effectsContainer = this.effects;
    }
  }

  /* -------------------------------------------- */

  /** @inheritdoc */
  _refreshEffects() {
    // Call parent implementation to position effects
    super._refreshEffects();
    // The TokenMesh applies a scale to fit its texture into the grid rect, and the effects
    // container (now a child of TokenMesh) inherits that scale. Counteract it so icons
    // render at their intended size. Also, the TokenMesh's origin is at its center, so
    // offset the effects container to align with the top-left corner, accounting for scale.
    if ( this.effects && this.mesh ) {
      const sx = this.mesh.scale.x;
      const sy = this.mesh.scale.y;
      this.effects.scale.set(1 / sx, 1 / sy);
      this.effects.position.set(-this.w / (2 * sx), -this.h / (2 * sy));
    }
  }

  /* -------------------------------------------- */

  /**
   * Custom sorting function for token draw order.
   * Order: higher elevation on top > smaller tokens on top > player characters above NPCs > more recently moved on top.
   * @param {Token} tokenA  First token
   * @param {Token} tokenB  Second token
   * @returns {number} Sorting order
   */
  static sortTokens(tokenA, tokenB) {
    // First sort by elevation: higher elevation appears on top
    const elevDiff = (tokenA.document.elevation || 0) - (tokenB.document.elevation || 0);
    if (elevDiff !== 0) return elevDiff;

    // Second sort by size: smaller tokens should appear on top (higher z-index)
    const tokenASize = tokenA.document.width * tokenA.document.height;
    const tokenBSize = tokenB.document.width * tokenB.document.height;
    if ( tokenASize !== tokenBSize ) return tokenBSize - tokenASize;

    // Third sort by actor type: player characters ("character") appear above NPCs
    const tokenAType = tokenA.document.actor?.type;
    const tokenBType = tokenB.document.actor?.type;
    const tokenAisPlayer = tokenAType === "character";
    const tokenBisPlayer = tokenBType === "character";
    if ( tokenAisPlayer !== tokenBisPlayer ) return tokenAisPlayer - tokenBisPlayer;

    // Fourth sort by last moved time: more recently moved tokens appear on top
    // Uses static Map to track movement timestamps; defaults to 0 if not yet moved
    const tokenAMovedTime = Token5e.lastMoved.get(tokenA.document.id) ?? 0;
    const tokenBMovedTime = Token5e.lastMoved.get(tokenB.document.id) ?? 0;
    return (tokenAMovedTime - tokenBMovedTime)
      || ((tokenA.document.sort ?? 0) - (tokenB.document.sort ?? 0));
  }

  /* -------------------------------------------- */

  /** @inheritdoc */
  _onUpdate(...args) {
    const [data] = args;
    const positionChanged = Object.hasOwn(data, "x") || Object.hasOwn(data, "y");
    if ( positionChanged ) {
      Token5e.lastMoved.set(this.document.id, Date.now());

      // Guard the whole canvas access: _onUpdate can fire before the canvas has drawn (e.g. during
      // initial scene load), and canvas.primary is the deepest of these accesses.
      scheduleTokenSort();
    }
    return super._onUpdate(...args);
  }

  /* -------------------------------------------- */

  /** @inheritdoc */
  _onDelete(...args) {
    // Evict this token's movement timestamp so `lastMoved` does not grow without bound.
    // Note core only dispatches this while the token is rendered (docs/foundry.js:12378), so this
    // is an immediate-cleanup fast path; pruneLastMoved() on canvasReady is what guarantees the
    // map stays bounded, including for tokens deleted while off-canvas.
    Token5e.lastMoved.delete(this.document?.id);
    return super._onDelete(...args);
  }

  /* -------------------------------------------- */

  /**
   * Specialized drawing function for HP bars.
   * @param {number} number      The Bar number
   * @param {PIXI.Graphics} bar  The Bar container
   * @param {object} data        Resource data for this bar
   * @private
   */
  _drawHPBar(number, bar, data) {

    // Extract health data
    const hp = this.document.actor?.system?.attributes?.hp || {};
    let {value=0, max=0, temp=0, tempmax=0, armor=0} = hp;
    temp = Number(temp);
    tempmax = Number(tempmax);
    armor = Number(armor);

    // Differentiate between effective maximum and displayed maximum
    const effectiveMax = Math.max(0, max + tempmax);
    const displayMax = Math.max(0, max + (tempmax > 0 ? tempmax : 0));

    // Allocate percentages of the total
    const tempPct = displayMax > 0 ? Math.clamped(temp, 0, displayMax) / displayMax : 0;
    const colorPct = displayMax > 0 ? Math.clamped(value, 0, effectiveMax) / displayMax : 0;
    const hpColor = dnd5e.documents.Actor5e.getHPColor(value, effectiveMax);

    // Determine colors to use
    const blk = 0x000000;
    const c = CONFIG.DND5E.tokenHPColors;

    // Determine the container size (logic borrowed from core)
    if ( !canvas?.dimensions ) return;
    const w = this.w;
    let h = Math.max((canvas.dimensions.size / 12), 8);
    if ( this.document.height >= 2 ) h *= 1.6;
    const bs = Math.clamped(h / 8, 1, 2);
    const bs1 = bs+1;

    // Overall bar container
    bar.clear();
    bar.beginFill(blk, 0.5).lineStyle(bs, blk, 1.0).drawRoundedRect(0, 0, w, h, 3);

    // Temporary maximum HP
    if (tempmax > 0) {
      const pct = max / effectiveMax;
      bar.beginFill(c.tempmax, 1.0).lineStyle(1, blk, 1.0).drawRoundedRect(pct*w, 0, (1-pct)*w, h, 2);
    }

    // Maximum HP penalty
    else if (tempmax < 0) {
      const pct = max > 0 ? (max + tempmax) / max : 0;
      bar.beginFill(c.negmax, 1.0).lineStyle(1, blk, 1.0).drawRoundedRect(pct*w, 0, (1-pct)*w, h, 2);
    }

    // Health bar
    bar.beginFill(hpColor, 1.0).lineStyle(bs, blk, 1.0).drawRoundedRect(0, 0, colorPct*w, h, 2);

    // Temporary hit points
    if ( temp > 0 ) {
      const tempWidth = Math.max(0, (tempPct*w)-(2*bs1));
      if ( tempWidth > 0 ) {
        bar.beginFill(c.temp, 1.0).lineStyle(1, blk, 1.0).drawRoundedRect(bs1, bs1, tempWidth, h-(2*bs1), 1);
      }
    }

    // Armor Mastery hit points — drawn last on top with transparency so THP shows through
    if ( armor > 0 ) {
      const ahpPct = displayMax > 0 ? Math.clamped(armor, 0, displayMax) / displayMax : 0;
      const armorWidth = Math.max(0, (ahpPct*w)-(2*bs1));
      if ( armorWidth > 0 ) {
        bar.beginFill(c.armor, 1).lineStyle(1, blk, 1.0).drawRoundedRect(bs1, bs1, armorWidth, h-(2*bs1), 1);
      }
    }

    // Set position
    let posY = (number === 0) ? (this.h - h) : 0;
    bar.position.set(0, posY);
  }
}
