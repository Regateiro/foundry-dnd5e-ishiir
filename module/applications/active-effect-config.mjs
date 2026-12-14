import ActiveEffect5e from "../documents/active-effect.mjs";

/** Template containing the rest-based duration controls. */
const TEMPLATE = "systems/dnd5e/templates/apps/effect-duration-rests.hbs";

/** The Duration tab and the injected fieldset. */
const DURATION_TAB = '.tab[data-tab="duration"]';
const REST_FIELDS = ".effect-duration-rests";

/**
 * Append the rest-based duration controls to an active effect config sheet.
 *
 * The fieldset is injected through the `renderActiveEffectConfig` hook rather than a dedicated
 * sheet subclass. Foundry dispatches render hooks for every class in the inheritance chain, so
 * this also applies to effect sheets provided by other modules (for example DAE), without
 * replacing their default sheet or their own fields. When DAE's editor is active the fieldset is
 * inserted before its "Special Duration" block, otherwise it is appended to the Duration tab.
 * @param {ActiveEffectConfig} app  The sheet being rendered.
 * @param {JQuery} html             The rendered sheet.
 * @returns {Promise<void>}
 */
async function injectRestDurationFields(app, html) {
  if ( !html.find(DURATION_TAB).length || html.find(REST_FIELDS).length ) return;

  const rests = ActiveEffect5e.getRestDuration(app.object);
  const timing = ActiveEffect5e.getRestTiming(app.object);
  const content = await renderTemplate(TEMPLATE, {
    rests: rests ?? "",
    isDawn: timing === "dawn",
    isDusk: timing !== "dawn"
  });

  // The sheet may have been closed or re-rendered while the template was rendering.
  const tab = html.find(DURATION_TAB);
  if ( !tab.length || tab.find(REST_FIELDS).length ) return;

  // Place the fieldset before DAE's "Special Duration" block when present so the rest-based
  // controls sit with the standard duration fields. Other sheets receive it at the end of the tab.
  const specialDuration = tab.find(".effect-special-duration").first();
  const anchor = specialDuration.length ? specialDuration.parent() : null;
  if ( anchor?.length ) anchor.before(content);
  else tab.append(content);
}

/**
 * Register the hook that injects the rest-based duration controls into effect config sheets.
 * Called once during system initialization.
 * @returns {void}
 */
export function registerEffectDurationFields() {
  Hooks.on("renderActiveEffectConfig", (app, html) => {
    injectRestDurationFields(app, html).catch(err => {
      console.error("dnd5e | Failed to render rest duration fields", err);
    });
  });
}
