import { GroupCheckManager } from "../canvas/group-check.mjs";

export default class GroupCheckApplication extends Application {
  static #instance = null;

  static #hooksRegistered = false;

  /**
   * Shared promise for an in-flight close, so repeated close calls reuse it instead of starting
   * overlapping jQuery slide-up animations.
   * @type {Promise<void>|null}
   */
  #closePromise = null;

  /**
   * Shared promise for an in-flight render, so a close triggered before the window finishes
   * rendering waits for the element to exist before closing it.
   * @type {Promise<void>|null}
   */
  #renderPromise = null;

  /**
   * Register the hooks that keep the tally window in sync with the active check.
   * Must be called during system initialization so a restored check can open the window before
   * any application instance has been created lazily by the canvas button.
   */
  static initialize() {
    if ( GroupCheckApplication.#hooksRegistered ) return;
    GroupCheckApplication.#hooksRegistered = true;
    const existing = () => GroupCheckApplication.#instance;
    Hooks.on("dnd5e.groupCheckStart", () => existing()?.refresh());
    Hooks.on("dnd5e.groupCheckEnd", () => existing()?.refresh());
    Hooks.on("dnd5e.groupCheckRender", () => GroupCheckApplication.getInstance().render(true));
    Hooks.on("dnd5e.groupCheckRefresh", () => existing()?.refresh());
    Hooks.on("dnd5e.groupCheckClose", () => existing()?.close({force: true}));
  }

  /* -------------------------------------------------- */

  static getInstance() {
    if ( !GroupCheckApplication.#instance ) {
      GroupCheckApplication.#instance = new GroupCheckApplication();
    }
    return GroupCheckApplication.#instance;
  }

  /* -------------------------------------------------- */

  constructor() {
    super();
    GroupCheckApplication.initialize();
  }

  /* -------------------------------------------------- */

  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      classes: ["dnd5e"],
      template: "systems/dnd5e/templates/group-check/application.hbs",
      title: game.i18n.localize("DND5E.GroupCheck"),
      width: 400,
      height: "auto",
      popOut: true
    });
  }

  /* -------------------------------------------------- */

  render(force=false, options={}) {
    if ( !game.user?.isGM ) return this;
    // Foundry's _render() no-ops while another render is in progress. Do not replace the tracked
    // promise in that case, or close() could stop waiting for the first render to finish.
    if ( this.#renderPromise ) return this;
    const states = Application.RENDER_STATES;
    const render = this._render(force, options).catch(err => {
      this._state = states.ERROR;
      Hooks.onError("Application#render", err, {
        msg: `An error occurred while rendering ${this.constructor.name} ${this.appId}`,
        log: "error",
        ...options
      });
    });
    this.#renderPromise = render.finally(() => {
      this.#renderPromise = null;
    });
    return this;
  }

  /* -------------------------------------------- */

  /** @inheritdoc */
  close(options={}) {
    if ( this.#closePromise ) return this.#closePromise;
    const render = this.#renderPromise ?? Promise.resolve();
    this.#closePromise = render
      .catch(() => {})
      .then(() => super.close(options))
      .finally(() => {
        this.#closePromise = null;
      });
    return this.#closePromise;
  }

  /* -------------------------------------------------- */

  getData() {
    const check = GroupCheckManager.getActiveCheck();
    if ( !check ) {
      return {
        active: false,
        skills: Object.entries(CONFIG.DND5E.skills).map(([k, v]) => ({
          key: k, label: game.i18n.localize(v.label)
        }))
      };
    }
    const entries = Object.entries(check.results).map(([id, r]) => ({
      id, name: r.name, total: r.total
    }));
    return {
      active: true,
      skillLabel: game.i18n.localize(CONFIG.DND5E.skills[check.skill]?.label ?? ""),
      entries,
      count: entries.length,
      hasEntries: entries.length > 0
    };
  }

  /* -------------------------------------------------- */

  activateListeners(html) {
    super.activateListeners(html);
    html.find(".start-check").click(this._onStartCheck.bind(this));
    html.find(".end-check").click(this._onEndCheck.bind(this));
    html.find(".cancel-check").click(this._onCancel.bind(this));
    // Bind "change" only, not "change blur": jQuery fires change during the blur sequence and
    // then blur, so binding both invoked the handler twice per edit. change alone still covers
    // both blur-after-edit and Enter.
    html.find("input[data-actor-id]").on("change", this._onEditResult.bind(this));
    html.find(".remove-actor").click(this._onRemoveActor.bind(this));
  }

  /* -------------------------------------------------- */

  _onStartCheck(event) {
    event.preventDefault();
    const skillId = this.element.find("select[name='skill']").val();
    if ( skillId ) GroupCheckManager.start(skillId);
  }

  /* -------------------------------------------------- */

  _onEndCheck(event) {
    event.preventDefault();
    GroupCheckManager.end();
  }

  /* -------------------------------------------------- */

  _onCancel(event) {
    event.preventDefault();
    GroupCheckManager.cancel();
  }

  /* -------------------------------------------------- */

  _onEditResult(event) {
    const actorId = event.currentTarget.dataset.actorId;
    const newTotal = Number(event.currentTarget.value);
    if ( actorId && !isNaN(newTotal) ) GroupCheckManager.updateResult(actorId, newTotal);
  }

  /* -------------------------------------------------- */

  _onRemoveActor(event) {
    event.preventDefault();
    const actorId = event.currentTarget.dataset.actorId;
    if ( actorId ) GroupCheckManager.removeResult(actorId);
  }

  /* -------------------------------------------------- */

  refresh() {
    if ( this.rendered ) this.render(true);
  }
}
