import ActiveEffect5e from "../documents/active-effect.mjs";

/**
 * A specialized configuration sheet for Active Effects.
 *
 * Extends the core sheet so that Sieg5e's rest-based duration controls appear in the Duration tab.
 * The core template is reused deliberately: a system cannot override Foundry's own
 * `templates/sheets/active-effect-config.html`, so the extra fieldset is rendered as a system
 * partial and appended to the Duration tab before the sheet is displayed. This keeps the sheet
 * working identically across the supported Foundry generations without maintaining a fork of the
 * core markup.
 */
export default class ActiveEffectConfig5e extends ActiveEffectConfig {

  /** @inheritdoc */
  async _renderInner(...args) {
    const html = await super._renderInner(...args);
    const rests = ActiveEffect5e.getRestDuration(this.object);
    const timing = ActiveEffect5e.getRestTiming(this.object);
    const content = await renderTemplate("systems/dnd5e/templates/apps/effect-duration-rests.hbs", {
      rests: rests ?? "",
      isDawn: timing === "dawn",
      isDusk: timing !== "dawn"
    });
    html.find('.tab[data-tab="duration"]').append(content);
    return html;
  }
}
