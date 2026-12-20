const MODULE_ID = "arcaneo-dnd5e-character-sheet-exporter";
// Keep the existing action identifier used by module.css.
const exportsInProgress = new WeakSet();
const CONTROL_ACTION = "arcaneo-dnd5e-sheet-exporter-export-html";
const PROJECT_URL = "https://github.com/ARCANEO-dev/arcaneo-dnd5e-character-sheet-exporter";
const PATREON_URL = "https://www.patreon.com/ARCANEO";
const REMOTE_ENABLE = "remoteImages";
const REMOTE_HOSTS = "remoteImageHosts";
const DEFAULT_REMOTE_HOST = "raw.githubusercontent.com";
const IDENTIFIABLE_INVENTORY_TYPES = new Set(["weapon", "equipment", "consumable", "loot", "container", "backpack", "tool"]);

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, REMOTE_ENABLE, {
    name: "Remote images",
    hint: "Allow HTTPS image downloads from the authorized hosts during export.",
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register(MODULE_ID, REMOTE_HOSTS, {
    name: "Authorized image hosts",
    hint: "Exact host names, separated by spaces or commas. Enable only sources you trust and have permission to use.",
    scope: "world", config: true, type: String, default: DEFAULT_REMOTE_HOST
  });
});

Hooks.on("getHeaderControlsApplicationV2", (app, controls) => {
  tryAddExportControl(app, controls);
});

Hooks.on("getHeaderControlsActorSheetV2", (app, controls) => {
  tryAddExportControl(app, controls);
});

function tryAddExportControl(app, controls) {
  const actor = app?.actor ?? app?.document;
  if (!actor) return;
  if (!(app instanceof foundry.applications.sheets.ActorSheetV2)) return;
  if (!canExport(actor)) return;
  if (controls.some(c => c.action === CONTROL_ACTION)) return;

  controls.unshift({
    action: CONTROL_ACTION,
    label: "ARCANEO Export Shareable Sheet (HTML)",
    icon: "fa-solid fa-file-arrow-down",
    visible: true,
    onClick: async () => exportActorAsHtml(actor)
  });
}

function canExport(actor) {
  return game.system?.id === "dnd5e" && actor?.type === "character" &&
    Boolean(game.user?.isGM || actor.isOwner);
}

async function exportActorAsHtml(actor) {
  if (!canExport(actor) || exportsInProgress.has(actor)) return;
  exportsInProgress.add(actor);
  try {
    ui.notifications.info("Preparing ARCANEO HTML…");
    const assets = createAssetStore(getRemoteImagePolicy());
    const itemsAtStart = getActorItems(actor);
    const allowedAtStart = itemsAtStart.filter(isShareableItem);
    const unidentifiedAtStart = itemsAtStart.filter(isPublicUnidentifiedItem);
    const activitiesAtStart = allowedAtStart.filter(({ type }) => type === "weapon" || type === "spell")
      .map(item => [item, activityCollection(item.system?.activities).filter(isShareableActivity)]);
    const [portrait, data] = await Promise.all([
      assets.get(actor.img),
      buildActorExportData(actor, assets)
    ]);
    if (!canExport(actor)) return;
    const liveItems = new Set(getActorItems(actor));
    if (allowedAtStart.some(item => !liveItems.has(item) || !isShareableItem(item)) ||
        unidentifiedAtStart.some(item => !liveItems.has(item) || !isPublicUnidentifiedItem(item)) ||
        activitiesAtStart.some(([item, previous]) => {
          if (!previous.length) return false;
          const current = new Set(activityCollection(item.system?.activities));
          return previous.some(activity => !current.has(activity) || !isShareableActivity(activity));
        })) {
      ui.notifications.warn("Item visibility changed. Export again to get a current shareable sheet.");
      return;
    }
    // A formerly visible effect may be concealed or removed while another image is loading.
    // Re-check the current set, then keep only the assets the surviving cards actually use.
    const liveEffects = new Set(getApplicableEffects(actor));
    const privateOrigins = privateItemOrigins(actor);
    data.effects = data.effects.filter(({ document }) =>
      liveEffects.has(document) && isPassiveEffect(document, privateOrigins));
    // Read the public alias and description immediately before saving; never use the original item's image.
    data.inventory.push(...unidentifiedAtStart.map(publicUnidentifiedCard)
      .sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang)));
    data.portrait = portrait;
    data.assets = referencedAssets(data, assets.entries);
    const { diagnostics, count } = assets.summarizeFailures();
    data.assetFailures = count;
    data.assetDiagnostics = diagnostics;
    const html = buildExportHtml(data);
    const safeName = slugify(actor.name || "").slice(0, 100) || "character";

    foundry.utils.saveDataToFile(html, "text/html;charset=utf-8",
      `${safeName}-arcaneo-character-sheet.html`);
    if (count) ui.notifications.warn(`HTML downloaded with image placeholders (${count}). See the footer for details.`);
    else ui.notifications.info("ARCANEO HTML downloaded.");
  } catch (error) {
    // Do not put actor names, contents or URL tokens in notifications/logs.
    console.error(`${MODULE_ID} | Export failed (${error instanceof TypeError ? "TypeError" : "Error"})`);
    ui.notifications.error("ARCANEO HTML export failed. No file was saved.");
  } finally {
    exportsInProgress.delete(actor);
  }
}

function isShareableItem(item) {
  return Boolean(item && item.system?.identified !== false && item.isHidden !== true);
}

function isPublicUnidentifiedItem(item) {
  return Boolean(item && item.system?.identified === false && item.isHidden !== true &&
    IDENTIFIABLE_INVENTORY_TYPES.has(item.type));
}

function publicUnidentifiedCard(item) {
  // D&D5e 6.1.2 IdentifiableTemplate defines only unidentified.name and unidentified.description.
  // The normal img is shared with the identified view; an icon placeholder avoids disclosing the true image.
  const source = item.system.unidentified;
  const name = typeof source?.name === "string" ? readableFoundryText(maskUnidentifiedReferences(source.name)).trim() : "";
  const quantity = item.system.quantity;
  return {
    unidentified: true,
    name: name || "Unidentified item",
    quantity: Number.isSafeInteger(quantity) && quantity >= 0 ? quantity : null,
    description: typeof source?.description === "string" ? cleanHtml(source.description, true) : ""
  };
}

function getActorItems(actor) {
  if (!actor?.items) return [];
  if (Array.isArray(actor.items)) return actor.items;
  if (Array.isArray(actor.items.contents)) return actor.items.contents;
  return Array.from(actor.items);
}

function getActorEffects(actor) {
  if (!actor?.effects) return [];
  if (Array.isArray(actor.effects)) return actor.effects;
  if (Array.isArray(actor.effects.contents)) return actor.effects.contents;
  return Array.from(actor.effects);
}

function getApplicableEffects(actor) {
  return typeof actor.allApplicableEffects === "function" ? [...actor.allApplicableEffects()] : getActorEffects(actor);
}

async function buildActorExportData(actor, assets) {
  const system = actor.system ?? {};
  const details = system.details ?? {};
  const attributes = system.attributes ?? {};
  const abilities = system.abilities ?? {};
  const traits = system.traits ?? {};
  const currency = system.currency ?? {};
  const resources = system.resources ?? {};
  const skills = system.skills ?? {};
  const actorItems = getActorItems(actor);
  const items = actorItems.filter(isShareableItem);
  const visibleContainers = new Map(items.filter(i => ["container", "backpack"].includes(i.type)).map(i => [i.id, i.name]));
  const actorEffects = getApplicableEffects(actor);
  const privateOrigins = privateItemOrigins(actor);

  const inventoryTypes = new Set(["weapon", "equipment", "consumable", "loot", "container", "backpack"]);
  const featureTypes = new Set(["feat"]);

  const inventory = await Promise.all(items
    .filter(i => inventoryTypes.has(i.type))
    .sort(sortDocuments)
    .map(async item => ({
      name: item.name,
      img: await assets.get(item.img),
      type: item.type,
      quantity: item.system?.quantity ?? 1,
      containerName: visibleContainers.get(item.system?.container) ?? "",
      equipped: Boolean(item.system?.equipped),
      attunement: normalizeAttunement(item.system?.attunement, item.system?.attuned),
      rarity: item.system?.rarity || "—",
      weight: formatWeight(item.system?.weight),
      price: formatPrice(item.system?.price),
      activation: item.system?.activation?.type || "",
      uses: formatUses(item.system?.uses),
      activities: item.type === "weapon" ? summarizeActivities(item) : [],
      description: cleanHtml(item.system?.description?.value || item.system?.description || "")
    })));

  const featureItems = await Promise.all(items
    .filter(i => featureTypes.has(i.type))
    .sort(sortDocuments)
    .map(async item => ({
      name: item.name,
      img: await assets.get(item.img),
      type: item.type,
      uses: formatUses(item.system?.uses),
      activation: item.system?.activation?.type || "",
      description: cleanHtml(item.system?.description?.value || item.system?.description || "")
    })));

  const spells = await Promise.all(items
    .filter(i => i.type === "spell")
    .sort((a, b) => {
      const levelDiff = (a.system?.level ?? 0) - (b.system?.level ?? 0);
      if (levelDiff !== 0) return levelDiff;
      return a.name.localeCompare(b.name, game.i18n.lang);
    })
    .map(async item => ({
      name: item.name,
      img: await assets.get(item.img),
      level: item.system?.level ?? 0,
      school: localizeConfig(item.system?.school, CONFIG.DND5E?.spellSchools),
      preparation: localizeConfig(item.system?.method || item.system?.preparation?.mode, CONFIG.DND5E?.spellcasting),
      preparationStatus: getSpellPreparationStatus(item.system),
      ritual: hasItemProperty(item.system?.properties, "ritual"),
      concentration: hasItemProperty(item.system?.properties, "concentration"),
      activation: formatSpellActivation(item.system?.activation),
      range: formatRange(item.system?.range),
      target: formatTarget(item.system?.target),
      duration: formatDuration(item.system?.duration),
      components: formatComponents(item.system?.properties, item.system?.materials),
      activities: summarizeActivities(item),
      description: cleanHtml(item.system?.description?.value || item.system?.description || "")
    })));

  const toolItems = await Promise.all(items
    .filter(i => i.type === "tool")
    .sort(sortDocuments)
    .map(async item => ({
      name: item.name,
      img: await assets.get(item.img),
      ability: localizeAbility(item.system?.abilityMod ?? item.system?.ability),
      proficient: finiteNumber(item.system?.prof?.multiplier ?? item.system?.proficiencyMultiplier ?? item.system?.proficient),
      bonus: readableFoundryText(item.system?.bonus),
      description: cleanHtml(item.system?.description?.value || item.system?.description || "")
    })));

  const toolProficiencies = summarizeToolProficiencies(system.tools);
  const spellcastingStats = summarizeSpellcasting(actor, items);

  const skillEntries = Object.entries(skills)
    .map(([key, value]) => ({
      key,
      label: localizeSkill(key),
      ability: localizeAbility(value?.ability),
      mod: signed(resolveSkillMod(value)),
      passive: resolvePassiveSkill(value),
      proficiency: formatSkillProficiency(value?.value)
    }))
    .sort((a, b) => a.label.localeCompare(b.label, game.i18n.lang));

  const passiveEffects = (await Promise.all(actorEffects.filter(effect => isPassiveEffect(effect, privateOrigins)).map(async effect => {
    const source = effect.item ?? (effect.parent?.documentName === "Item" ? effect.parent : null);
    const eligible = () => isPassiveEffect(effect, privateItemOrigins(actor)) && getApplicableEffects(actor).includes(effect);
    const img = await assets.get(effect.img || effect.icon, eligible);
    if (!eligible()) return null;
    return {
      document: effect, name: effect.name, img, source: source?.name || actor.name,
      description: cleanHtml(effect.description)
    };
  }))).filter(Boolean);

  const featureGroups = groupBy(featureItems, item => titleCaseFeatureType(item.type));
  const spellGroups = groupBy(spells, spell => spell.level === 0 ? "Cantrips" : `Level ${spell.level}`);

  const classes = items.filter(i => i.type === "class").sort(sortDocuments);
  const subclasses = items.filter(i => i.type === "subclass").sort(sortDocuments);
  const speciesItem = items.filter(i => i.type === "race" || i.type === "ancestry").sort(sortDocuments)[0] ?? null;
  const backgroundItem = items.filter(i => i.type === "background").sort(sortDocuments)[0] ?? null;

  const featureSummary = {
    species: await buildFeatureSummaryCard(assets, speciesItem, details.race || details.species || details.origin?.species || "—", "Species"),
    background: await buildFeatureSummaryCard(assets, backgroundItem, details.background || details.origin?.background || "—", "Background"),
    class: await buildFeatureSummaryCollectionCard(assets, classes, summarizeClasses(actor), "Class"),
    subclass: await buildFeatureSummaryCollectionCard(assets, subclasses, subclasses.map(s => s.name).join(" / ") || "—", "Subclass", { hideIconWhenEmpty: true })
  };

  const biography = buildBiographyData(system);

  return {
    exportedAt: new Date().toLocaleString(),
    portrait: "",
    actorName: actor.name,
    header: {
      race: speciesItem?.name || documentLabel(details.race ?? details.species ?? details.origin?.species),
      classes: summarizeClasses(actor),
      background: backgroundItem?.name || documentLabel(details.background ?? details.origin?.background),
      alignment: details.alignment || "—",
      level: summarizeLevel(actor),
      xp: system.details?.xp?.value ?? details.xp?.value ?? details.xp ?? "—",
      prof: signed(attributes.prof ?? 0),
      ac: attributes.ac?.value ?? attributes.ac ?? "—",
      hp: formatHp(attributes.hp),
      speed: formatMovement(attributes.movement),
      initiative: formatInitiative(attributes.init),
      spellcasting: localizeAbility(attributes.spellcasting),
      creatureType: formatCreatureType(details.type ?? speciesItem?.system?.type ?? traits.type),
      size: configLabel(traits.size, CONFIG.DND5E?.actorSizes) || "—",
      passivePerception: resolvePassiveSkill(skills.prc)
    },
    details: {
      inspiration: attributes.inspiration ? "Yes" : "No",
      exhaustion: attributes.exhaustion ?? system.attributes?.exhaustion ?? 0,
      senses: formatSenses(attributes.senses, traits.senses),
      languages: formatTraitList(traits.languages, CONFIG.DND5E?.languages, { sort: true, titleCase: true }),
      resistances: formatTraitList(traits.dr, CONFIG.DND5E?.damageTypes, { sort: true, titleCase: true }),
      immunities: formatTraitList(traits.di, CONFIG.DND5E?.damageTypes, { sort: true, titleCase: true }),
      vulnerabilities: formatTraitList(traits.dv, CONFIG.DND5E?.damageTypes, { sort: true, titleCase: true }),
      conditionImmunities: formatTraitList(traits.ci, CONFIG.DND5E?.conditionTypes, { sort: true, titleCase: true }),
      currency: formatCurrency(currency),
      resources: formatResources(resources),
      spellSlots: formatSpellSlots(system.spells),
      spellcastingStats,
      weaponProficiencies: summarizeProficiencyTrait(traits.weaponProf, "weapon"),
      armorProficiencies: summarizeProficiencyTrait(traits.armorProf, "armor"),
      hitDice: formatHitDice(attributes.hd),
      // A prepared aggregate includes the weight of hidden or unidentified equipment.
      encumbrance: formatEncumbrance(attributes.encumbrance, actor.type, actorItems.length !== items.length),
      abilities: Object.entries(abilities).map(([key, value]) => ({
        key: key.toUpperCase(),
        label: localizeAbility(key),
        value: value?.value ?? "—",
        mod: signed(value?.mod ?? 0),
        save: signed(resolveAbilitySave(value)),
        saveProf: finiteNumber(value?.save?.prof?.multiplier ?? value?.proficient)
      }))
    },
    skills: skillEntries,
    tools: toolItems,
    toolProficiencies,
    inventory,
    featureGroups,
    featureSummary,
    spellGroups,
    effects: passiveEffects.sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang)),
    biography
  };
}

function buildExportHtml(data) {
  const moduleVersion = escapeHtml(game.modules.get(MODULE_ID)?.version ?? "2.0.0");
  const detailsGrid = [
    ["Species", data.header.race],
    ["Classes", data.header.classes],
    ["Level", data.header.level],
    ["Background", data.header.background],
    ["Alignment", data.header.alignment],
    ["XP", data.header.xp],
    ["Proficiency Bonus", data.header.prof],
    ["Armor Class", data.header.ac],
    ["Hit Points", data.header.hp],
    ["Speed", data.header.speed],
    ["Initiative", data.header.initiative],
    ["Spellcasting Ability", data.header.spellcasting],
    ["Creature Type", data.header.creatureType || "—"],
    ["Size", data.header.size],
    ["Hit Dice (available / total)", data.details.hitDice],
    ["Encumbrance (carried / capacity)", data.details.encumbrance],
    ["Weapon Proficiencies", data.details.weaponProficiencies],
    ["Armor Proficiencies", data.details.armorProficiencies],
    ["Languages", data.details.languages],
    ["Senses", data.details.senses],
    ["Resistances", data.details.resistances],
    ["Immunities", data.details.immunities],
    ["Vulnerabilities", data.details.vulnerabilities],
    ["Condition Immunities", data.details.conditionImmunities],
    ["Currency", data.details.currency],
    ...(data.details.spellSlots ? [["Spell Slots", data.details.spellSlots]] : []),
    ...(data.details.resources ? [["Resources", data.details.resources]] : [])
  ];

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <meta http-equiv="x-dns-prefetch-control" content="off">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'sha256-xzd0xByWHgkbQxwoGjKsEoIMRXsIo/s8IOhzfBr7WPk='; base-uri 'none'; form-action 'none'; object-src 'none'">
  <title>${escapeHtml(data.actorName)} - ARCANEO Character Sheet Exporter</title>
  <style>
    :root {
      --bg: #0f1117;
      --panel: #141a25;
      --panel-2: #1b2332;
      --panel-3: #101521;
      --line: #36425d;
      --line-soft: rgba(122, 143, 187, 0.18);
      --gold: #d9b36c;
      --gold-soft: rgba(217, 179, 108, 0.14);
      --text: #edf2ff;
      --muted: #aab4c9;
      --shadow: rgba(0,0,0,0.45);
      --radius: 16px;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px;
      color: var(--text);
      font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background:
        radial-gradient(circle at top, rgba(139, 32, 48, 0.28), transparent 28%),
        radial-gradient(circle at bottom right, rgba(62, 88, 132, 0.18), transparent 28%),
        linear-gradient(180deg, #0e1016 0%, #0b0e14 60%, #080a0f 100%);
      min-height: 100vh;
    }
    .sheet {
      max-width: 1540px;
      margin: 0 auto;
      border: 1px solid var(--line);
      border-radius: 22px;
      overflow: hidden;
      background: linear-gradient(180deg, rgba(255,255,255,0.02), rgba(255,255,255,0.01)), var(--panel-3);
      box-shadow: 0 24px 70px var(--shadow);
    }
    .hero {
      background:
        linear-gradient(180deg, rgba(120, 18, 32, 0.55), rgba(16, 21, 33, 0.92)),
        radial-gradient(circle at 50% 0%, rgba(255,255,255,0.06), transparent 45%);
      border-bottom: 1px solid var(--line);
      padding: 26px;
    }
    .hero-grid {
      display: grid;
      grid-template-columns: 240px minmax(0, 1fr);
      gap: 22px;
      align-items: start;
    }
    .portrait {
      border: 1px solid rgba(217,179,108,0.28);
      border-radius: 18px;
      overflow: hidden;
      background: #121722;
      aspect-ratio: 0.78;
      box-shadow: inset 0 0 0 1px rgba(255,255,255,0.03);
    }
    .portrait img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .identity { display: flex; flex-direction: column; gap: 18px; min-width: 0; }
    .title-row { display: flex; justify-content: space-between; gap: 18px; align-items: flex-start; flex-wrap: wrap; }
    .title-block h1 {
      margin: 0;
      font-family: Georgia, "Times New Roman", serif;
      font-size: 3rem;
      line-height: 1;
      letter-spacing: 0.01em;
      color: #fffaf0;
      text-shadow: 0 2px 10px rgba(0,0,0,0.25);
    }
    .subtitle {
      margin-top: 8px;
      color: #f0d7a6;
      font-size: 1rem;
      display: flex;
      gap: 10px;
      flex-wrap: wrap;
    }
    .meta-note { color: var(--muted); font-size: 0.92rem; margin-top: 6px; }
    .hero-stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
      gap: 12px;
    }
    .hero-card, .detail-card, .ability-card, .list-card, .bio-card, .sidebar-card, .section-block, .compact-card, .tool-card {
      background: linear-gradient(180deg, rgba(255,255,255,0.03), rgba(255,255,255,0.01));
      border: 1px solid var(--line);
      border-radius: var(--radius);
      box-shadow: inset 0 1px 0 rgba(255,255,255,0.03);
    }
    .hero-card { padding: 14px 14px 12px; min-height: 84px; background: linear-gradient(180deg, rgba(16,21,33,0.72), rgba(24,31,46,0.82)); }
    .label {
      color: var(--muted);
      font-size: 0.72rem;
      text-transform: uppercase;
      letter-spacing: 0.11em;
      margin-bottom: 6px;
    }
    .hero-card .value, .detail-card .value { color: #ffffff; font-size: 1.06rem; line-height: 1.35; word-break: break-word; }
    .ability-bar { display: grid; grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); gap: 10px; margin-top: 4px; }
    .ability-chip {
      background: linear-gradient(180deg, rgba(15,20,31,0.92), rgba(30,37,52,0.9));
      border: 1px solid var(--line);
      border-radius: 14px;
      padding: 12px 10px;
      text-align: center;
    }
    .ability-chip .abbr { color: var(--gold); font-size: 0.78rem; letter-spacing: 0.08em; text-transform: uppercase; }
    .ability-chip .score { font-size: 2rem; font-weight: 700; line-height: 1.1; margin-top: 4px; }
    .ability-chip .mods { margin-top: 5px; font-size: 0.9rem; color: var(--muted); }
    .tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      background: rgba(17,22,34,0.92);
    }
    .toolbar { padding: 18px 26px; border-bottom: 1px solid var(--line); }
    .tabs { padding: 18px 26px 0; }
    .toolbar button, .tab-button {
      appearance: none;
      cursor: pointer;
      border-radius: 999px;
      border: 1px solid var(--line);
      color: var(--text);
      background: linear-gradient(180deg, rgba(42,52,74,0.9), rgba(22,28,41,0.95));
      padding: 10px 16px;
      font-size: 0.95rem;
      transition: 140ms ease;
    }
    .toolbar button:hover, .tab-button:hover { transform: translateY(-1px); border-color: rgba(217,179,108,0.55); }
    .tab-button.active {
      background: linear-gradient(180deg, rgba(217,179,108,0.28), rgba(48,39,19,0.28));
      border-color: rgba(217,179,108,0.65);
      color: #fff5dd;
    }
    .tab-panel { display: none; padding: 26px; }
    .tab-panel.active { display: block; }
    .section-title { margin: 0 0 14px; font-family: Georgia, "Times New Roman", serif; font-size: 1.8rem; color: #fff7e8; }
    .section-subtitle { margin: 0 0 12px; font-size: 0.95rem; color: var(--gold); letter-spacing: 0.06em; text-transform: uppercase; }
    .details-layout { display: grid; grid-template-columns: 1.25fr 0.95fr; gap: 18px; }
    .detail-grid { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
    .detail-card, .sidebar-card, .bio-card, .section-block { padding: 16px; }
    .sidebar-stack { display: grid; gap: 14px; }
    .hero-mini { display: grid; gap: 10px; grid-template-columns: 1fr 1fr; }
    .hero-mini .mini {
      border: 1px solid var(--line-soft);
      border-radius: 12px;
      padding: 10px 12px;
      background: rgba(255,255,255,0.02);
    }
    .hero-mini .mini .k { font-size: 0.72rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.08em; }
    .hero-mini .mini .v { margin-top: 4px; color: #fff; }
    .save-proficiency { display: block; color: var(--gold); }
    .activity-notes { margin-top: 10px; white-space: pre-line; overflow-wrap: anywhere; color: var(--muted); }
    .skill-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 12px;
      margin-bottom: 18px;
    }
    .skill-card {
      border: 1px solid var(--line-soft);
      border-radius: 14px;
      padding: 14px;
      background: rgba(255,255,255,0.02);
    }
    .skill-head { display: flex; justify-content: space-between; gap: 10px; align-items: baseline; }
    .skill-name { font-weight: 700; color: #fff; }
    .skill-mod { color: var(--gold); font-weight: 700; }
    .skill-meta { margin-top: 6px; font-size: 0.9rem; color: var(--muted); display: flex; gap: 10px; flex-wrap: wrap; }
    .tool-grid, .compact-grid { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, 140px); justify-content: center; }
    .feature-summary-grid { display: grid; gap: 14px; grid-template-columns: repeat(4, minmax(0, 1fr)); margin-top: 18px; }
    .tool-card { padding: 14px; text-align: center; width: 100%; }
    .tool-card .icon-wrap, .compact-card .icon-wrap {
      width: 68px;
      height: 68px;
      margin: 0 auto 10px;
      border-radius: 16px;
      overflow: hidden;
      border: 1px solid var(--line);
      background: rgba(255,255,255,0.03);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .tool-card .icon-wrap img, .compact-card .icon-wrap img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .tool-card .name, .compact-card .name { color: #fff; font-weight: 700; line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; min-height: 2.5em; }
    .tool-card .meta { margin-top: 6px; color: var(--muted); font-size: 0.88rem; }
    .list-grid { display: grid; gap: 14px; }
    .list-card {
      padding: 14px;
      display: grid;
      grid-template-columns: 56px minmax(0,1fr);
      gap: 14px;
      align-items: start;
    }
    .item-icon {
      width: 56px;
      height: 56px;
      border-radius: 12px;
      overflow: hidden;
      border: 1px solid var(--line);
      background: rgba(255,255,255,0.03);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .item-icon img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .item-icon .fallback, .compact-card .fallback, .tool-card .fallback { color: var(--gold); font-size: 1.2rem; }
    .card-title-row { display: flex; align-items: center; gap: 10px; justify-content: space-between; flex-wrap: wrap; margin-bottom: 8px; }
    .card-title { margin: 0; color: #fffaf2; font-size: 1.08rem; }
    .pill-row { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 10px;
      border-radius: 999px;
      font-size: 0.82rem;
      color: #e7edf9;
      background: rgba(66,82,117,0.28);
      border: 1px solid rgba(122,143,187,0.25);
    }
    .description, .bio-content { color: #dfe7f7; line-height: 1.6; font-size: 0.95rem; }
    .group-stack { display: grid; gap: 18px; }
    .compact-card {
      width: 140px;
      min-height: 120px;
      padding: 16px 12px 14px;
      text-align: center;
      position: relative;
      transition: 140ms ease;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: flex-start;
    }
    .feature-summary-grid .compact-card { width: 100%; min-width: 0; }
    .card-reading { margin-top: 6px; width: 100%; font-size: .85rem; text-align: left; }
    .card-reading summary { cursor: pointer; color: var(--gold); }
    .card-reading-text { margin-top: 6px; overflow-wrap: anywhere; white-space: pre-wrap; }
    .identity { overflow-wrap: anywhere; }
    .portrait .fallback { display:grid; height:100%; place-items:center; color:var(--gold); }
    .compact-card:hover { transform: translateY(-2px); border-color: rgba(217,179,108,0.5); }
    .compact-card .meta { margin-top: 6px; color: var(--muted); font-size: 0.84rem; }
    .bio-grid { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
    .empty-state {
      padding: 18px;
      border: 1px dashed var(--line);
      border-radius: 14px;
      color: var(--muted);
      background: rgba(255,255,255,0.015);
    }
    .arcaneo-footer {
      max-width: 1540px;
      margin: 18px auto 0;
      padding: 12px 18px 4px;
      text-align: center;
      font-size: 12px;
      color: var(--muted);
    }

    .footer {
      border-top: 1px solid var(--line);
      padding: 18px 26px 24px;
      color: var(--muted);
      font-size: 0.92rem;
      background: rgba(17,22,34,0.92);
    }
    .footer a { color: var(--gold); }
    .footer-links { display: flex; flex-wrap: wrap; gap: .35rem 1rem; margin-block: .4rem; }
    .footer details { margin-top: .5rem; }
    @media (max-width: 1100px) {
      .hero-grid, .details-layout { grid-template-columns: 1fr; }
      .hero-stats { grid-template-columns: repeat(3, minmax(120px, 1fr)); }
      .ability-bar { grid-template-columns: repeat(4, minmax(96px, 1fr)); }
    }
    @media (max-width: 760px) {
      body { padding: 12px; }
      .hero { padding: 18px; }
      .hero-stats { grid-template-columns: repeat(2, minmax(120px, 1fr)); }
      .ability-bar { grid-template-columns: repeat(2, minmax(96px, 1fr)); }
      .list-card { grid-template-columns: 1fr; }
      .feature-summary-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @media (max-width: 400px) {
      .hero-stats, .ability-bar { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .detail-grid, .skill-grid, .bio-grid { grid-template-columns: minmax(0,1fr); }
      .tab-panel { padding: 14px; }
    }
    @media print {
      body { background: #fff; color: #000; padding: 0; }
      .sheet { max-width: none; border: none; box-shadow: none; background: #fff; }
      .toolbar, .tabs { display: none !important; }
      .tab-panel { display: block !important; page-break-inside: avoid; }
      .hero, .footer { background: #fff; }
      .title-block h1, .section-title, .section-subtitle, .subtitle, .meta-note, .label, .tool-card .meta, .compact-card .meta, .card-reading summary { color:#222; }
      .card-reading:not([open]) .card-reading-text { content-visibility: visible; display:block; }
      .hero-card, .detail-card, .list-card, .bio-card, .sidebar-card, .section-block, .compact-card, .tool-card, .ability-chip, .skill-card {
        background: #fff; border-color: #bbb; color: #000;
      }
      .description, .bio-content, .hero-card .value, .detail-card .value, .skill-name, .tool-card .name, .compact-card .name, .hero-mini .mini .v { color: #000; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <header class="hero">
      <div class="hero-grid">
        <div class="portrait">${data.portrait ? renderAssetImage(data.portrait, `Portrait of ${data.actorName}`) : `<div class="empty-state" style="margin:12px;">No image</div>`}</div>
        <div class="identity">
          <div class="title-row">
            <div class="title-block">
              <h1>${escapeHtml(data.actorName)}</h1>
              <div class="subtitle">
                <span>${escapeHtml(data.header.classes)}</span>
                <span>•</span>
                <span>${escapeHtml(data.header.race)}</span>
                <span>•</span>
                <span>${escapeHtml(data.header.alignment)}</span>
              </div>
              <div class="meta-note">ARCANEO Character Sheet Exporter • Foundry VTT • ${escapeHtml(data.exportedAt)}</div>
            </div>
          </div>
          <div class="hero-stats">
            ${renderHeadlineCard("Level", data.header.level)}
            ${renderHeadlineCard("Armor Class", data.header.ac)}
            ${renderHeadlineCard("Hit Points", data.header.hp)}
            ${renderHeadlineCard("Speed", data.header.speed)}
            ${renderHeadlineCard("Proficiency", data.header.prof)}
            ${renderHeadlineCard("Passive Perception", data.header.passivePerception)}
          </div>
          <div class="ability-bar">
            ${data.details.abilities.map(ability => `
              <div class="ability-chip">
                <div class="abbr">${escapeHtml(ability.key)}</div>
                <div class="score">${escapeHtml(ability.value)}</div>
                <div class="mods">Mod ${escapeHtml(ability.mod)}</div>
              </div>
            `).join("")}
          </div>
        </div>
      </div>
    </header>
    <nav class="tabs">
      <button class="tab-button active" type="button" aria-pressed="true" data-tab="details">Details</button>
      <button class="tab-button" type="button" aria-pressed="false" data-tab="skills-tools">Skills &amp; Tools</button>
      <button class="tab-button" type="button" aria-pressed="false" data-tab="inventory">Inventory</button>
      <button class="tab-button" type="button" aria-pressed="false" data-tab="features">Features</button>
      <button class="tab-button" type="button" aria-pressed="false" data-tab="spellbook">Spellbook</button>
      <button class="tab-button" type="button" aria-pressed="false" data-tab="effects">Effects</button>
      <button class="tab-button" type="button" aria-pressed="false" data-tab="biography">Biography</button>
    </nav>

    <section class="tab-panel active" data-panel="details">
      <h2 class="section-title">Details</h2>
      <div class="details-layout">
        <div>
          <div class="detail-grid">
            ${detailsGrid.map(([label, value]) => renderDetailCard(label, value)).join("\n")}
          </div>
        </div>
        <aside class="sidebar-stack">
          <div class="sidebar-card">
            <h3 class="section-subtitle">Saving Throws</h3>
            <div class="hero-mini">
              ${data.details.abilities.map(ability => `
                <div class="mini">
                  <div class="k">${escapeHtml(ability.key)}</div>
                  <div class="v">${escapeHtml(ability.save)}${ability.saveProf > 0
                    ? ` <small class="save-proficiency">${escapeHtml(formatSkillProficiency(ability.saveProf))}</small>` : ""}</div>
                </div>
              `).join("")}
            </div>
          </div>
          <div class="sidebar-card">
            <h3 class="section-subtitle">Summary</h3>
            <div class="hero-mini">
              <div class="mini"><div class="k">XP</div><div class="v">${escapeHtml(data.header.xp)}</div></div>
              <div class="mini"><div class="k">Spellcasting</div><div class="v">${escapeHtml(data.header.spellcasting)}</div></div>
              <div class="mini"><div class="k">Initiative</div><div class="v">${escapeHtml(data.header.initiative)}</div></div>
              <div class="mini"><div class="k">Inspiration</div><div class="v">${escapeHtml(data.details.inspiration)}</div></div>
            </div>
          </div>
        </aside>
      </div>
    </section>

    <section class="tab-panel" data-panel="skills-tools">
      <h2 class="section-title">Skills &amp; Tools</h2>
      <section class="section-block">
        <h3 class="section-subtitle">Skills</h3>
        <div class="skill-grid">
          ${data.skills.length ? data.skills.map(skill => `
            <div class="skill-card">
              <div class="skill-head">
                <div class="skill-name">${escapeHtml(skill.label)}</div>
                <div class="skill-mod">${escapeHtml(skill.mod)}</div>
              </div>
              <div class="skill-meta">
                <span>${escapeHtml(skill.ability)}</span>
                <span>Passive ${escapeHtml(skill.passive)}</span>
                <span>${escapeHtml(skill.proficiency)}</span>
              </div>
            </div>
          `).join("") : `<div class="empty-state">No skills found.</div>`}
        </div>
      </section>
      <section class="section-block" style="margin-top:18px;">
        <h3 class="section-subtitle">Tool Proficiencies</h3>
        <div class="tool-grid">
          ${(data.toolProficiencies ?? []).map(renderToolCard).join("\n") || `<div class="empty-state">No tool proficiencies listed.</div>`}
        </div>
      </section>
      <section class="section-block" style="margin-top:18px;">
        <h3 class="section-subtitle">Tool Items</h3>
        <div class="tool-grid">
          ${data.tools.length ? data.tools.map(tool => renderToolCard(tool)).join("\n") : `<div class="empty-state">No tools found.</div>`}
        </div>
      </section>
    </section>

    <section class="tab-panel" data-panel="inventory">
      <h2 class="section-title">Inventory</h2>
      <div class="list-grid">
        ${data.inventory.length ? data.inventory.map(item => renderRichListCard(item, item.unidentified ? [
          item.quantity === null ? "" : `Quantity: ${item.quantity}`
        ] : [
          item.type && `Type: ${capitalize(item.type)}`,
          `Quantity: ${item.quantity}`,
          item.containerName && `Container: ${item.containerName}`,
          `Equipped: ${item.equipped ? "Yes" : "No"}`,
          `Attunement: ${item.attunement}`,
          `Rarity: ${formatDisplayText(item.rarity)}`,
          `Weight: ${item.weight}`,
          `Price: ${item.price}`,
          item.activation ? `Activation: ${item.activation}` : "",
          item.uses ? `Uses: ${item.uses}` : ""
        ], item.description)).join("\n") : `<div class="empty-state">No inventory items found.</div>`}
      </div>
    </section>

    <section class="tab-panel" data-panel="features">
      <h2 class="section-title">Features</h2>
      <div class="group-stack">
        ${Object.keys(data.featureGroups).length ? Object.entries(data.featureGroups).map(([groupName, entries]) => `
          <section class="section-block">
            <h3 class="section-subtitle">${escapeHtml(groupName)}</h3>
            <div class="compact-grid">
              ${entries.map(item => renderCompactCard(item, buildFeatureTooltip(item))).join("\n")}
            </div>
          </section>
        `).join("\n") : `<div class="empty-state">No features found.</div>`}
        <section class="section-block">
          <h3 class="section-subtitle">Character Summary</h3>
          <div class="feature-summary-grid">
            ${renderCompactCard(data.featureSummary.species, data.featureSummary.species.tooltip, "Species")}
            ${renderCompactCard(data.featureSummary.background, data.featureSummary.background.tooltip, "Background")}
            ${renderCompactCard(data.featureSummary.class, data.featureSummary.class.tooltip, "Class")}
            ${renderCompactCard(data.featureSummary.subclass, data.featureSummary.subclass.tooltip, "Subclass")}
          </div>
        </section>
      </div>
    </section>

    <section class="tab-panel" data-panel="spellbook">
      <h2 class="section-title">Spellbook</h2>
      ${data.details.spellcastingStats?.length ? `<div class="detail-grid">
        ${data.details.spellcastingStats.map(({ name, attack, dc }) => renderDetailCard(name,
          [attack !== null ? `Spell attack ${signed(attack)}` : "", dc !== null ? `Spell save DC ${dc}` : ""].filter(Boolean).join(" • "))).join("")}
      </div>` : ""}
      <div class="group-stack">
        ${Object.keys(data.spellGroups).length ? Object.entries(data.spellGroups).map(([groupName, entries]) => `
          <section class="section-block">
            <h3 class="section-subtitle">${escapeHtml(groupName)}</h3>
            <div class="compact-grid">
              ${entries.map(spell => renderCompactCard(spell, buildSpellTooltip(spell), spell.preparationStatus)).join("\n")}
            </div>
          </section>
        `).join("\n") : `<div class="empty-state">No spells found.</div>`}
      </div>
    </section>

    <section class="tab-panel" data-panel="effects">
      <h2 class="section-title">Effects</h2>
      <div class="compact-grid">
        ${data.effects.length ? data.effects.map(effect => renderCompactCard(effect, buildEffectTooltip(effect), effect.source)).join("\n") : `<div class="empty-state">No passive effects found.</div>`}
      </div>
    </section>

    <section class="tab-panel" data-panel="biography">
      <h2 class="section-title">Biography</h2>
      <div class="group-stack">
        ${data.biography.summaryFields.length ? `
          <section class="bio-card">
            <h3 class="section-subtitle">Character Details</h3>
            <div class="bio-grid">
              ${data.biography.summaryFields.map(([label, value]) => renderDetailCard(label, value)).join("\n")}
            </div>
          </section>
        ` : ""}
        ${data.biography.personalityFields.length ? `
          <section class="bio-card">
            <h3 class="section-subtitle">Personality</h3>
            <div class="bio-grid">
              ${data.biography.personalityFields.map(([label, value]) => renderDetailCard(label, value)).join("\n")}
            </div>
          </section>
        ` : ""}
        <article class="bio-card">
          <h3 class="section-subtitle">Backstory</h3>
          <div class="bio-content">${data.biography.backstory || `<p class="empty-state" style="margin:0;">No public biography available.</p>`}</div>
        </article>
      </div>
    </section>

    <footer class="footer">
      <div><strong>ARCANEO – DnD5e Character Sheet Exporter</strong> • v${moduleVersion} • Software © 2026 ARCANEO</div>
      <nav class="footer-links" aria-label="ARCANEO links">
        <a href="${PROJECT_URL}" target="_blank" rel="noopener noreferrer">GitHub</a>
        <a href="${PATREON_URL}" target="_blank" rel="noopener noreferrer">Patreon</a>
      </nav>
      <div>Unofficial module. Third-party content remains subject to its own rights and licenses.</div>
      ${renderAssetDiagnostics(data.assetDiagnostics, data.assetFailures)}
    </footer>
  </div>

  ${renderAssetRegistry(data.assets)}
  <noscript><style>.tab-panel { display:block !important; } .tabs { display:none !important; }</style></noscript>
  <script>
    (() => {
    const registry = document.getElementById('arcaneo-assets');
    const assets = new Map(Array.from(registry.content.querySelectorAll('img'), img => [img.dataset.asset, img.getAttribute('src')]));
    document.querySelectorAll('img[data-asset]').forEach(img => {
      const src = assets.get(img.dataset.asset);
      if (src) {
        img.addEventListener('error', () => {
          const label = img.alt || 'Image unavailable';
          const fallback = document.createElement('span');
          fallback.className = 'fallback';
          fallback.setAttribute('role', 'img');
          fallback.setAttribute('aria-label', label);
          fallback.textContent = '✦';
          img.replaceWith(fallback);
        }, { once: true });
        img.src = src;
      }
    });
    const buttons = document.querySelectorAll('.tab-button');
    const panels = document.querySelectorAll('.tab-panel');
    buttons.forEach(button => {
      button.addEventListener('click', () => {
        const tab = button.dataset.tab;
        buttons.forEach(b => { b.classList.toggle('active', b === button); b.setAttribute('aria-pressed', String(b === button)); });
        panels.forEach(panel => panel.classList.toggle('active', panel.dataset.panel === tab));
      });
    });
    })();
  </script>

</body>
</html>`;
}

const INLINE_IMAGE_LIMIT = 2 * 1024 * 1024; // Existing limit for inline data URLs.
const LOCAL_IMAGE_LIMIT = 10 * 1024 * 1024;
const REMOTE_IMAGE_LIMIT = 5 * 1024 * 1024;
const ASSET_BUDGET = 20 * 1024 * 1024; // Distinct raster bytes before Base64 encoding.
const MAX_IMAGE_SOURCES = 256;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"]);

const ASSET_MESSAGES = Object.freeze({
  disabled: "Remote images disabled",
  host: "Remote host not authorized",
  address: "Unsupported image address or format",
  missing: "Image unavailable",
  format: "Unsupported or invalid raster",
  size: "Image exceeds the size or dimension limit",
  unavailable: "Download blocked or unavailable (network, CORS or redirect)",
  timeout: "Image deadline exceeded",
  budget: "Export image limit reached"
});

function getRemoteImagePolicy() {
  try {
    if (game.settings?.get(MODULE_ID, REMOTE_ENABLE) !== true) return null;
    return parseImageHosts(game.settings.get(MODULE_ID, REMOTE_HOSTS));
  } catch { return null; }
}

function parseImageHosts(raw) {
  const values = typeof raw === "string" ? raw.slice(0, 4096).toLowerCase().split(/[\s,;]+/) : [];
  return new Set(values.filter(validRemoteHost).slice(0, 64));
}

function validRemoteHost(host) {
  return host.length <= 253 &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/.test(host) &&
    !/\.(?:localhost|local|internal|test|invalid|lan|home|intranet)$/.test(host);
}

function safeImageSource(path, remoteHosts = null, report = () => {}) {
  if (typeof path !== "string") return null;
  if (/^data:/i.test(path)) {
    if (path.length > Math.ceil(INLINE_IMAGE_LIMIT / 3) * 4 + 128) return null;
    const m = /^data:(image\/(?:png|jpeg|webp|gif|avif));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(path);
    return m ? { key: path, mime: m[1].toLowerCase(), base64: m[2] } : null;
  }
  if (path.length > 4096 || /[\\\u0000-\u0020]/.test(path.replace(/ /g, "%20")) || path.startsWith("//")) return null;
  const current = new URL(window.location.origin);
  const base = new URL(foundry.utils.getRoute?.("") || "/", current);
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  const url = new URL(path, base);
  if (url.origin !== current.origin) {
    // No implicit cross-origin resolution, URL credentials, custom ports, query tokens or redirects.
    if (!/^https:\/\//i.test(path) || url.protocol !== "https:" || url.port || url.username || url.password ||
        url.search || url.hash || !validRemoteHost(url.hostname)) return null;
    const remotePath = decodeURIComponent(url.pathname);
    if (/[%\\\u0000-\u001f]/.test(remotePath) || !/\.(?:png|jpe?g|webp)$/i.test(remotePath)) return null;
    if (!remoteHosts) { report("disabled"); return null; }
    if (!remoteHosts.has(url.hostname)) { report("host"); return null; }
    return { key: url.href, url, remote: true };
  }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;
  if (!url.pathname.startsWith(base.pathname)) return null;
  const file = decodeURIComponent(url.pathname.slice(base.pathname.length));
  if (!file || /[%\\\u0000-\u001f]/.test(file) || file.split("/").some(part => part === ".." || part === ".")) return null;
  if (!/\.(?:png|jpe?g|webp|gif|avif)$/i.test(file) || /^(?:api|join|auth|setup|game|socket\.io)(?:\/|$)/i.test(file)) return null;
  url.hash = "";
  return { key: url.href, url };
}

function imageSignature(mime, bytes) {
  const is = (offset, value) => [...value].every((c, i) => bytes[offset+i] === c.charCodeAt(0));
  switch (mime) {
    case "image/png": return bytes[0] === 137 && is(1, "PNG\r\n\u001a\n");
    case "image/jpeg": return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    case "image/webp": return is(0, "RIFF") && is(8, "WEBP");
    case "image/gif": return is(0, "GIF87a") || is(0, "GIF89a");
    case "image/avif": return is(4, "ftyp") && (is(8, "avif") || is(8, "avis"));
    default: return false;
  }
}

// Inspect supported remote formats before saving to keep decoded images bounded.
function remoteImageDimensions(mime, bytes) {
  const n = bytes.length;
  const u16 = i => bytes[i] * 256 + bytes[i + 1];
  const le16 = i => bytes[i] + bytes[i + 1] * 256;
  const le24 = i => le16(i) + bytes[i + 2] * 65536;
  const le32 = i => le24(i) + bytes[i + 3] * 16777216;
  const be32 = i => u16(i) * 65536 + u16(i + 2);
  const marker = i => String.fromCharCode(...bytes.subarray(i, i + 4));
  if (mime === "image/png") {
    if (n < 33 || marker(12) !== "IHDR" || be32(8) !== 13) return null;
    for (let i = 8; i + 12 <= n;) {
      const length = be32(i);
      if (i + 12 + length > n || marker(i + 4) === "acTL") return null;
      if (marker(i + 4) === "IEND") return [be32(16), be32(20)];
      i += 12 + length;
    }
  } else if (mime === "image/jpeg") {
    for (let i = 2; i + 4 <= n;) {
      if (bytes[i++] !== 0xff) return null;
      while (i < n && bytes[i] === 0xff) i++;
      const kind = bytes[i++];
      if (kind === 0xda || kind === 0xd9 || i + 2 > n) return null;
      const length = u16(i);
      if (length < 2 || i + length > n) return null;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(kind)) {
        return length >= 8 ? [u16(i + 5), u16(i + 3)] : null;
      }
      i += length;
    }
  } else if (mime === "image/webp" && n >= 25 && le32(4) + 8 === n) {
    const kind = marker(12);
    const length = le32(16);
    if (20 + length + (length % 2) > n) return null;
    if (kind === "VP8X" && length === 10 && !(bytes[20] & 2)) {
      return [le24(24) + 1, le24(27) + 1];
    }
    if (kind === "VP8L" && length >= 5 && bytes[20] === 0x2f) {
      return [(le16(21) & 0x3fff) + 1, ((le24(22) >>> 6) & 0x3fff) + 1];
    }
    if (kind === "VP8 " && length >= 10 && bytes[23] === 0x9d && bytes[24] === 1 && bytes[25] === 0x2a) {
      return [le16(26) & 0x3fff, le16(28) & 0x3fff];
    }
  }
  return null;
}

async function readImage(source, timeLeft, report = () => {}) {
  if (source.base64) {
    const raw = atob(source.base64);
    if (raw.length > INLINE_IMAGE_LIMIT) return null;
    const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
    return imageSignature(source.mime, bytes) ? { blob: new Blob([bytes], { type: source.mime }), size: bytes.length } : null;
  }
  const limit = source.remote ? REMOTE_IMAGE_LIMIT : LOCAL_IMAGE_LIMIT;
  const response = await fetch(source.url, {
    method: "GET", credentials: source.remote ? "omit" : "same-origin",
    mode: source.remote ? "cors" : "same-origin", redirect: "error", referrerPolicy: "no-referrer",
    ...(source.remote ? { cache: "no-store" } : {}),
    signal: AbortSignal.timeout(Math.max(1, Math.min(6000, timeLeft)))
  });
  const mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  const refusal = !response.ok || !response.body ? "missing" :
    Number(response.headers.get("content-length")) > limit ? "size" :
    !IMAGE_TYPES.has(mime) || (source.remote && !["image/png", "image/jpeg", "image/webp"].includes(mime)) ? "format" : "";
  if (refusal) {
    report(refusal);
    await response.body?.cancel().catch(() => {});
    return null;
  }
  const reader = response.body.getReader();
  const parts = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { report("size"); await reader.cancel(); return null; }
      parts.push(value);
    }
  } finally { reader.releaseLock(); }
  const blob = new Blob(parts, { type: mime });
  const signature = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  if (!imageSignature(mime, signature)) { report("format"); return null; }
  if (source.remote) {
    const dimensions = remoteImageDimensions(mime, new Uint8Array(await blob.arrayBuffer()));
    if (!dimensions?.every(n => Number.isInteger(n) && n > 0)) { report("format"); return null; }
    if (dimensions.some(n => n > 4096) || dimensions[0] * dimensions[1] > 4_194_304) {
      report("size"); return null;
    }
  }
  return { blob, size };
}

function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Image read error"));
    reader.onabort = reader.onerror;
    reader.readAsDataURL(blob);
  });
}

function createAssetStore(remoteHosts = null) {
  const cache = new Map(), blocked = new Map(), entries = [], queue = [];
  const problems = [];
  let running = 0, bytes = 0, next = 0;
  const deadline = performance.now() + 18000;
  function failed(reason, eligible) {
    problems.push({ reason, eligible });
  }
  function summarizeFailures() {
    const diagnostics = Object.create(null);
    let count = 0;
    for (const { reason, eligible } of problems) {
      if (!eligible.some(check => check())) continue;
      diagnostics[reason] = (diagnostics[reason] || 0) + 1;
      count++;
    }
    return { diagnostics, count };
  }
  function drain() {
    while (running < 4 && queue.length) {
      const { source, resolve, id, eligible } = queue.shift();
      running++;
      let reason = "format";
      (async () => {
        if (!eligible.some(check => check())) return null;
        const remaining = Math.ceil(deadline - performance.now());
        if (remaining <= 0) { reason = "timeout"; return ""; }
        if (bytes >= ASSET_BUDGET) { reason = "budget"; return ""; }
        const data = await readImage(source, remaining, value => { reason = value; });
        if (!eligible.some(check => check())) return null;
        if (!data) return "";
        if (bytes + data.size > ASSET_BUDGET) { reason = "budget"; return ""; }
        bytes += data.size;
        const url = await blobToDataURL(data.blob);
        if (!eligible.some(check => check())) { bytes -= data.size; return null; }
        entries.push({ id, url });
        return id;
      })().catch(error => {
        reason = ["AbortError", "TimeoutError"].includes(error?.name) ? "timeout" : "unavailable";
        return "";
      }).then(result => {
        if (result === "") failed(reason, eligible);
        if (result === null) cache.delete(source.key);
        resolve(result || "");
        running--;
        drain();
      });
    }
  }
  return { entries, summarizeFailures, get failures() { return summarizeFailures().count; }, get(path, check = () => true) {
    if (!path || !check()) return Promise.resolve("");
    let source, reason = "address";
    try { source = safeImageSource(path, remoteHosts, value => { reason = value; }); } catch { source = null; }
    if (!source) {
      const checks = blocked.get(path);
      if (checks) {
        if (!checks.includes(check) && checks.length < MAX_IMAGE_SOURCES) checks.push(check);
      } else {
        const eligible = [check];
        failed(reason, eligible);
        if (blocked.size < MAX_IMAGE_SOURCES && typeof path === "string" && path.length <= 4096) blocked.set(path, eligible);
      }
      return Promise.resolve("");
    }
    if (cache.has(source.key)) {
      const pending = cache.get(source.key);
      if (!pending.eligible.includes(check) && pending.eligible.length < MAX_IMAGE_SOURCES) pending.eligible.push(check);
      return pending.result;
    }
    if (cache.size >= MAX_IMAGE_SOURCES) { failed("budget", [check]); return Promise.resolve(""); }
    const eligible = [check];
    const result = new Promise(resolve => queue.push({ source, resolve, eligible, id: `a${++next}` }));
    cache.set(source.key, { result, eligible });
    drain();
    return result;
  } };
}

function referencedAssets(data, entries) {
  const cards = [...data.tools, ...data.inventory, ...data.effects, ...Object.values(data.featureSummary),
    ...Object.values(data.featureGroups).flat(), ...Object.values(data.spellGroups).flat()];
  const used = new Set([data.portrait, ...cards.map(card => card.img)]);
  return entries.filter(({ id }) => used.has(id));
}

function renderAssetDiagnostics(diagnostics, failures = 0) {
  if (!failures) return "";
  const reasons = Object.entries(diagnostics ?? {}).map(([key, count]) =>
    `<li>${escapeHtml(ASSET_MESSAGES[key] || "Other")}: ${Number(count)}</li>`).join("");
  return `<details><summary>Image placeholders: ${Number(failures)}</summary><ul>${reasons}</ul></details>`;
}

function renderAssetRegistry(assets = []) {
  return `<template id="arcaneo-assets">${assets.map(({id, url}) =>
    `<img data-asset="${escapeHtml(id)}" src="${escapeHtml(url)}" alt="">`).join("")}</template>`;
}

function renderAssetImage(id, alt = "") {
  return `<img data-asset="${escapeHtml(id)}" alt="${escapeHtml(alt)}">`;
}


function documentLabel(value) {
  if (value?.system?.identified === false || value?.isHidden === true) return "—";
  if (typeof value?.name === "string") return value.name || "—";
  if (typeof value !== "string" || !value.trim() || /^[A-Za-z0-9]{16}$/.test(value)) return "—";
  return value;
}

function summarizeClasses(actor) {
  const classes = getActorItems(actor).filter(i => i.type === "class" && i.system?.identified !== false && i.isHidden !== true);
  if (!classes.length) return documentLabel(actor.system?.details?.class);
  return classes.map(c => `${c.name} ${c.system?.levels ?? ""}`.trim()).join(" / ");
}

function summarizeLevel(actor) {
  const classes = getActorItems(actor).filter(i => i.type === "class" && i.system?.identified !== false && i.isHidden !== true);
  if (!classes.length) return actor.system?.details?.level ?? "—";
  const total = classes.reduce((sum, c) => sum + Number(c.system?.levels ?? 0), 0);
  return total || actor.system?.details?.level || "—";
}

function formatHp(hp) {
  if (!hp) return "—";
  const value = hp.value ?? hp.current ?? "—";
  const max = hp.max ?? "—";
  const temp = hp.temp ? ` + ${hp.temp} temp` : "";
  return `${value} / ${max}${temp}`;
}

function formatMovement(movement) {
  if (!movement) return "—";
  const units = movement.units || "ft";
  const modeLabels = { walk: "Walk", burrow: "Burrow", climb: "Climb", fly: "Fly", swim: "Swim" };
  for (const key of Object.keys(movement.speeds ?? {})) {
    if (!Object.hasOwn(modeLabels, key)) Object.defineProperty(modeLabels, key, { value: localizeConfig(key, CONFIG.DND5E?.movementTypes), enumerable: true });
  }
  const parts = [];
  for (const [key, label] of Object.entries(modeLabels)) {
    const raw = movement.speeds?.[key] ?? movement[key];
    let value = raw;
    if (raw && typeof raw === "object") value = raw.total ?? raw.value ?? raw.base ?? "";
    if (value === null || value === undefined || value === "" || Number(value) <= 0 || !Number.isFinite(Number(value))) continue;
    parts.push(`${label} ${value}${units ? ` ${units}` : ""}`.trim());
  }
  if (movement.hover) parts.push("Hover");
  if (movement.special && typeof movement.special === "string" && movement.special.trim()) parts.push(movement.special.trim());
  return parts.join(" • ") || "—";
}

function formatWeight(weight) {
  if (typeof weight === "number") return Number.isFinite(weight) ? String(weight) : "—";
  if (typeof weight === "string") return weight.trim() || "—";
  const value = weight?.value;
  if (value === null || value === undefined || value === "" ||
      !["number", "string"].includes(typeof value) || !Number.isFinite(Number(value))) return "—";
  const units = typeof weight.units === "string" ? weight.units.trim() : "";
  return units ? `${value} ${units}` : String(value);
}

function formatPrice(price) {
  if (!price) return "—";
  if (typeof price === "string") return price;
  if (typeof price === "number") return `${price} gp`;
  const value = price.value ?? "—";
  const denom = price.denomination ?? price.currency ?? "gp";
  return `${value} ${denom}`;
}

function formatUses(uses) {
  if (!uses) return "";
  const max = finiteNumber(uses.max);
  const spent = finiteNumber(uses.spent) ?? 0;
  const recovery = [...new Set((Array.isArray(uses.recovery) ? uses.recovery.map(r => r?.period) : [uses.per]).filter(Boolean))].join(" / ");
  if (max === null) return "";
  const current = finiteNumber(uses.value) ?? Math.max(max - spent, 0);
  return `${current}/${max}${recovery ? ` • recharge ${recovery}` : ""}`;
}

function finiteNumber(value) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalizeAttunement(attunement, attuned) {
  if (attuned === true) return "Attuned";
  if (attunement === "required" || attunement === 1) return "Required (not attuned)";
  if (attunement === "optional") return "Optional (not attuned)";
  if (attunement === 2) return "Attuned";
  if (attunement === "" || attunement === 0) return "No";
  return "—";
}

function formatSpellActivation(data) {
  if (!data?.type) return "";
  const amount = finiteNumber(data.value);
  const type = localizeConfig(data.type, CONFIG.DND5E?.activityActivationTypes);
  return [amount > 0 ? amount : "", type, data.condition].filter(Boolean).join(" • ");
}

function formatSenses(senses, legacy) {
  if (!senses) return flattenObjectValues(legacy);
  const entries = Object.entries(senses.ranges ?? {})
    .filter(([, value]) => finiteNumber(value) > 0)
    .map(([key, value]) => [localizeConfig(key, CONFIG.DND5E?.senses), value, senses.units].filter(Boolean).join(" "));
  if (senses.special) entries.push(senses.special);
  return entries.join(" • ") || "—";
}

function formatSpellSlots(spells) {
  return Object.entries(spells ?? {}).filter(([key]) => /^(?:spell[1-9]|pact)$/.test(key))
    .sort(([x], [y]) => (x === "pact" ? 10 : Number(x.slice(5))) - (y === "pact" ? 10 : Number(y.slice(5))))
    .flatMap(([key, entry]) => {
      const current = finiteNumber(entry?.value);
      const max = finiteNumber(entry?.max ?? entry?.override);
      if (!(max > 0 || current > 0)) return [];
      return [`${key === "pact" ? "Pact" : `Level ${key.slice(5)}`} ${current ?? "—"}/${max ?? "—"}`];
    }).join(" • ");
}

function formatRange(range) {
  if (!range) return "";
  if (typeof range === "string") return range;
  const value = range.value ?? "";
  const units = range.units ?? "";
  const long = range.long ? ` / ${range.long}` : "";
  return `${value}${value && units ? " " : ""}${units}${long}`.trim();
}

function getSpellPreparationStatus(system) {
  const state = system?.prepared;
  // D&D5e 5.1+ stores the preparation state separately from the casting method.
  if (state === 2 || state === "2") return "Always Prepared";
  if (state === 1 || state === "1" || state === true) return "Prepared";
  if (state === 0 || state === "0" || state === false) return "Not Prepared";
  const legacy = system?.preparation;
  if (legacy?.mode === "always") return "Always Prepared";
  if (typeof legacy?.prepared === "boolean") {
    return legacy.prepared ? "Prepared" : "Not Prepared";
  }
  return "";
}

function formatTarget(target) {
  if (!target) return "";
  // Newer D&D5e separates affected targets and area templates.
  if (target.affects || target.template) {
    const affects = target.affects ?? {};
    const template = target.template ?? {};
    const parts = [];
    if (affects.type) {
      const count = affects.count;
      const prefix = count && String(count) !== "0" && affects.type !== "self" ? `${count} ` : "";
      parts.push(`${prefix}${affects.type}`);
    }
    if (template.type) {
      parts.push([template.size, template.units, template.type].filter(Boolean).join(" "));
    }
    if (parts.length) return parts.join(" • ");
  }
  const count = target.value ?? target.count ?? "";
  const type = target.type ?? "";
  const units = target.units ?? "";
  return [count, units, type].filter(Boolean).join(" ");
}

function formatDuration(duration) {
  if (!duration) return "";
  if (typeof duration === "string") return duration;
  return [duration.value, duration.units, duration.special].filter(Boolean).join(" ");
}

function getItemPropertyKeys(properties) {
  if (!properties) return [];
  if (properties instanceof Set || Array.isArray(properties)) {
    return Array.from(properties).filter(key => typeof key === "string");
  }
  if (typeof properties !== "object") return [];
  return Object.entries(properties)
    .filter(([, active]) => Boolean(active))
    .map(([key]) => key);
}

function hasItemProperty(properties, key) {
  return getItemPropertyKeys(properties).includes(key);
}

function formatComponents(properties, materials) {
  if (!properties && !materials) return "";
  const labels = { vocal: "V", verbal: "V", somatic: "S", material: "M" };
  const keys = new Set(getItemPropertyKeys(properties).map(key => labels[key]).filter(Boolean));
  const bits = ["V", "S", "M"].filter(key => keys.has(key));
  if (materials?.value) bits.push(`Materials: ${stripHtml(cleanHtml(materials.value))}`);
  const cost = finiteNumber(materials?.cost);
  if (cost > 0) bits.push(`Cost: ${cost} gp`);
  if (materials?.consumed) bits.push("Consumed");
  return bits.join(" • ");
}

/** Format already-prepared D&D5e data. Never roll dice, enrich HTML, resolve UUIDs or rederive bonuses. */
function configLabel(key, dictionary) {
  if (typeof key !== "string" || !key) return "";
  const entry = dictionary && Object.hasOwn(dictionary, key) ? dictionary[key] : undefined;
  const label = typeof entry === "string" ? entry : entry?.label;
  return typeof label === "string" ? (game.i18n.localize?.(label) ?? label) : capitalize(key);
}

function formatCreatureType(type) {
  if (typeof type === "string") return configLabel(type, CONFIG.DND5E?.creatureTypes) || "—";
  if (!type || typeof type !== "object") return "—";
  const label = type.value === "custom" ? type.custom : configLabel(type.value, CONFIG.DND5E?.creatureTypes);
  const subtype = typeof type.subtype === "string" ? type.subtype.trim() : "";
  return typeof label === "string" && label ? (subtype ? label + " (" + subtype + ")" : label) : subtype || "—";
}

function formatHitDice(hd) {
  const available = finiteNumber(hd?.value);
  const max = finiteNumber(hd?.max);
  if (available === null && max === null) return "—";
  const sizes = Object.entries(hd?.bySize ?? {}).flatMap(([size, value]) => {
    const n = finiteNumber(value);
    return /^d\d+$/.test(size) && n > 0 ? [n + size] : [];
  });
  return (available ?? "—") + " / " + (max ?? "—") + (sizes.length ? " (" + sizes.join(", ") + ")" : "");
}

function formatEncumbrance(encumbrance, type, concealWeight) {
  const max = finiteNumber(encumbrance?.max);
  const value = concealWeight ? null : finiteNumber(encumbrance?.value);
  if (max === null && value === null && !concealWeight) return "—";
  const base = CONFIG.DND5E?.encumbrance?.baseUnits;
  const metric = globalThis.dnd5e?.settings?.metricWeightUnits;
  const units = encumbrance?.units || (typeof metric === "boolean"
    ? (base?.[type] ?? base?.default)?.[metric ? "metric" : "imperial"] : "");
  const unitText = typeof units === "string" && units ? " " + units : "";
  const show = n => n === null ? "—" : n + unitText;
  return (concealWeight ? "Not shown" : show(value)) + " / " + show(max);
}

function traitLabel(key, trait) {
  if (typeof key !== "string" || !key || key.includes("Compendium.")) return "";
  const config = CONFIG.DND5E;
  const dictionary = config?.[trait + "Proficiencies"];
  // The official Trait helper uses an already cached, index-only base-item lookup.
  const keyLabel = globalThis.dnd5e?.documents?.Trait?.keyLabel;
  if (typeof keyLabel === "function" && config?.traits?.[trait]) {
    const label = keyLabel(key, { trait });
    if (typeof label === "string" && label !== key) return game.i18n.localize?.(label) ?? label;
  }
  const short = key.split(":").at(-1);
  if (!short || short === "*") return "";
  if (dictionary && Object.hasOwn(dictionary, short)) return configLabel(short, dictionary);
  if (trait === "tool") {
    const entry = config?.tools?.[short] ?? config?.vehicleTypes?.[short];
    if (typeof entry === "string" || entry?.label) return configLabel(short, { [short]: entry });
  }
  return toTitleCase(short.replace(/[-_]/g, " "));
}

function summarizeProficiencyTrait(data, trait) {
  const raw = data?.value;
  const values = Array.isArray(raw) || raw instanceof Set ? Array.from(raw) : [];
  const labels = values.map(value => traitLabel(value, trait)).filter(Boolean);
  if (typeof data?.custom === "string") labels.push(...data.custom.split(/[;,]/).map(s => readableFoundryText(s).trim()).filter(Boolean));
  return [...new Set(labels)].sort((a, b) => a.localeCompare(b, game.i18n.lang)).join(", ") || "—";
}

function summarizeToolProficiencies(tools) {
  return Object.entries(tools ?? {}).flatMap(([key, data]) => {
    const proficient = finiteNumber(data?.prof?.multiplier ?? data?.value);
    const name = traitLabel(key, "tool");
    if (!name || !(proficient > 0)) return [];
    return [{ name, ability: localizeAbility(data?.ability), proficient, total: data?.total, bonus: data?.bonus }];
  }).sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
}

function summarizeSpellcasting(actor, items) {
  const allowed = new Set(items);
  const entries = Object.values(actor.spellcastingClasses ?? {}).flatMap(item => {
    if (!allowed.has(item)) return [];
    const spellcasting = item.spellcasting;
    const attack = finiteNumber(spellcasting?.attack);
    const dc = finiteNumber(spellcasting?.save);
    if (attack === null && dc === null) return [];
    const owner = item.subclass;
    const fromSubclass = allowed.has(owner) && spellcasting?.progression !== item.system?.spellcasting?.progression;
    return [{ name: fromSubclass ? owner.name : item.name, attack, dc }];
  });
  if (entries.length) return entries;
  if (Object.values(actor.spellcastingClasses ?? {}).length) return [];
  const attributes = actor.system?.attributes;
  if (!attributes?.spellcasting && !items.some(item => item.type === "spell")) return [];
  const attack = finiteNumber(attributes?.spell?.attack);
  const dc = finiteNumber(attributes?.spell?.dc);
  return attack === null && dc === null ? [] : [{ name: "Primary Spellcasting", attack, dc }];
}

function activityCollection(activities) {
  // D&D5e's ActivityCollection is a Collection; plain data is only a sparser fallback.
  if (typeof activities?.values === "function") return [...activities.values()];
  if (!activities || typeof activities !== "object") return [];
  return Object.values(activities);
}

function isShareableActivity(activity) {
  return Boolean(activity && activity.isHidden !== true && activity.isRider !== true &&
    activity.visibility?.hidden !== true);
}

function summarizeActivities(item) {
  return activityCollection(item.system?.activities)
    .filter(isShareableActivity)
    .map(activity => {
      const labels = activity.labels ?? {};
      const values = [];
      if (activity.type === "attack" && typeof labels.toHit === "string" && labels.toHit.trim()) {
        values.push("Attack " + readableFoundryText(labels.toHit).trim());
      }
      const dc = finiteNumber(activity.save?.dc?.value);
      if (activity.type === "save" && dc !== null) {
        const abilities = activity.save?.ability;
        const names = abilities instanceof Set || Array.isArray(abilities)
          ? [...abilities].map(localizeAbility).join(" / ") : "";
        values.push("Save DC " + dc + (names ? " (" + names + ")" : ""));
      }
      const damage = labels.damages ?? labels.damage;
      if (Array.isArray(damage)) {
        const parts = damage.flatMap(part => {
          const nativeLabel = typeof part?.label === "string" ? part.label : "";
          const label = nativeLabel.trim();
          // D&D5e 6.1.2 removes numeric terms whose sum is zero. Its damage-label builder
          // then joins the present empty formula and type with a space (e.g. " Bludgeoning").
          // A missing/failed formula is undefined, not the native empty-formula zero shape.
          if (part?.formula === "" && /^\s+\S/.test(nativeLabel)) return ["0 " + readableFoundryText(label)];
          if (label && label !== "undefined" && !label.startsWith("undefined ")) return [readableFoundryText(label)];
          const formula = typeof part?.formula === "number" && Number.isFinite(part.formula) ? String(part.formula) : part?.formula;
          if (typeof formula !== "string" || !formula.trim()) return [];
          const type = configLabel(part.damageType, CONFIG.DND5E?.damageTypes ?? CONFIG.DND5E?.healingTypes);
          return [readableFoundryText(formula) + (type ? " " + type : "")];
        }).filter(Boolean);
        if (parts.length) values.push((activity.type === "heal" ? "Healing " : "Damage ") + parts.join(" + "));
      }
      for (const [label, key] of [["Activation", "activation"], ["Range", "range"], ["Duration", "duration"]]) {
        if (typeof labels[key] === "string" && labels[key].trim()) values.push(label + " " + readableFoundryText(labels[key]));
      }
      const kind = capitalize(typeof activity.type === "string" ? activity.type : "") || "Activity";
      const name = typeof activity.name === "string" && activity.name.trim() ? readableFoundryText(activity.name) : kind;
      return name + (name !== kind ? " (" + kind + ")" : "") + (values.length ? ": " + values.join(" • ") : "");
    });
}

const WORD_REFERENCE = /^[\p{L}][\p{L}\p{M}\p{N} '-]{0,59}$/u;
const RULE_DISPLAY_NAMES = Object.freeze({ brightlight: "Bright Light", dimlight: "Dim Light",
  unarmedstrike: "Unarmed Strike" });

function readableRulesReference(value) {
  const key = value.trim();
  const configured = /^(?:skill|condition|ability|rule)=(?:"([^"]+)"|([\p{L}\p{M}' -]+))(?: +rules=(?:2014|2024))?$/iu.exec(key);
  const name = configured ? configured[1] ?? configured[2] : key;
  if (Object.hasOwn(RULE_DISPLAY_NAMES, name.toLowerCase())) return RULE_DISPLAY_NAMES[name.toLowerCase()];
  return WORD_REFERENCE.test(name) ? toTitleCase(name) : "Rules reference";
}

/** Subset of Foundry text enrichers and observed importer tags. No reference is opened or evaluated. */
function readableFoundryText(text) {
  if (typeof text !== "string") return "";
  const variables = { mod: "ability modifier", prof: "proficiency bonus", item: "item value", classes: "class value",
    details: "character value", attributes: "attribute value", scaling: "scaling", scale: "scaling", abilities: "ability value" };
  const names = { r: "Roll", roll: "Roll", gr: "GM roll", gmroll: "GM roll", br: "Blind roll", blindroll: "Blind roll",
    sr: "Self roll", selfroll: "Self roll", attack: "Attack", check: "Check", concentration: "Concentration",
    damage: "Damage", heal: "Healing", healing: "Healing", save: "Saving throw", skill: "Skill check",
    tool: "Tool check", item: "Item reference", award: "Award", lookup: "Character reference", language: "Language" };
  // These lowercase importer tags encode public display names, not Foundry document UUIDs.
  // Lowercase @item is only treated as an importer tag if it also carries a source token.
  return text.replace(/@(spell|condition|item)\[([^\]\n]{1,300})\](?:\{([^{}\n]{1,500})\})?/g,
    (match, kind, value, label) => {
      const [name, source, caption, ...rest] = value.split("|").map(part => part.trim());
      if (kind === "item" && !source) return match;
      if (label) return label;
      if (!rest.length && WORD_REFERENCE.test(caption || name)) return toTitleCase(caption || name);
      return "Game reference";
    }
  ).replace(/@(UUID|Compendium|Actor|Item|JournalEntry|RollTable|Scene|Macro|Playlist|Cards|Page)\[[^\]\n]{1,2048}\](?:\{([^{}\n]{1,500})\})?/gi,
    (_all, _kind, label) => label || "Document reference"
  ).replace(/&Reference\[([^\]\n]{1,300})\](?:\{([^{}\n]{1,500})\})?/gi, (_all, key, label) =>
    label || readableRulesReference(key)
  ).replace(/\[\[([^\]\n]{1,2048})\]\](?:\{([^{}\n]{1,500})\})?/g, (_all, content, label) => {
    if (label) return label;
    const command = /^\/?([a-z]+)(?:\s+|$)(.*)$/i.exec(content);
    const type = command?.[1].toLowerCase();
    if (Object.hasOwn(names, type)) {
      let args = command[2];
      if (type === "lookup" || type === "item") return names[type];
      if (type === "save") {
        const longAbility = /^(str|dex|con|int|wis|cha) +format=long$/i.exec(args.trim());
        if (longAbility) return localizeAbility(longAbility[1].toLowerCase());
      }
      args = args.replace(/\b(?:activity|item|uuid|target)=(?:"[^"]*"|\S+)/gi, "")
        .replace(/\b(?:formula|type|ability|skill|tool|language)=/gi, "")
        .replace(/\bdc=/gi, "DC ").replace(/\s+/g, " ").trim();
      return names[type] + (args ? ": " + args : "");
    }
    return content.startsWith("/") ? "Game action" : content;
  }).replace(/(^|[^\p{L}\p{N}_.@])@([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)*)(?![a-z0-9_@]|\.[a-z0-9_])/giu,
    (_all, prefix, key) => prefix + "(" + (Object.hasOwn(variables, key.split(".")[0].toLowerCase())
      ? variables[key.split(".")[0].toLowerCase()] : "game value") + ")");
}

function flattenObjectValues(obj) {
  if (!obj || typeof obj !== "object") return obj || "—";
  return Object.entries(obj)
    .filter(([, value]) => typeof value === "number" && value > 0)
    .map(([key, value]) => `${capitalize(key)} ${value}`)
    .join(" • ") || "—";
}

function formatTraitList(trait, dictionary = null, options = {}) {
  if (!trait) return "—";
  if (typeof trait === "string") {
    const cleaned = trait.trim();
    if (!cleaned || /^select /i.test(cleaned)) return "—";
    return options.titleCase ? toTitleCase(cleaned) : cleaned;
  }

  const values = [];
  const pushValue = (entry) => {
    if (entry === null || entry === undefined || entry === "") return;
    let text = entry;
    if (dictionary && typeof entry === "string") {
      const dictEntry = dictionary[entry];
      if (typeof dictEntry === "string") text = dictEntry;
      else if (dictEntry?.label) text = dictEntry.label;
    }
    text = String(text).trim();
    if (!text || /^select /i.test(text) || text === "[object Set]") return;
    values.push(options.titleCase ? toTitleCase(text) : text);
  };

  const value = trait.value;
  if (Array.isArray(value)) value.forEach(pushValue);
  else if (value instanceof Set) Array.from(value).forEach(pushValue);
  else if (value && typeof value === "object") {
    for (const [key, active] of Object.entries(value)) {
      if (active) pushValue(key);
    }
  } else if (value) pushValue(value);

  if (Array.isArray(trait.custom)) trait.custom.forEach(pushValue);
  else if (typeof trait.custom === "string") {
    trait.custom.split(/[;,]/).map(s => s.trim()).filter(Boolean).forEach(pushValue);
  }

  const deduped = [...new Set(values)];
  if (options.sort) deduped.sort((a, b) => a.localeCompare(b, game.i18n.lang));
  return deduped.join(", ") || "—";
}

function formatCurrency(currency) {
  const order = ["pp", "gp", "ep", "sp", "cp"];
  const values = order.filter(key => currency[key] !== undefined).map(key => `${key.toUpperCase()}: ${currency[key]}`);
  return values.join(" • ") || "—";
}

function formatResources(resources) {
  const labels = { primary: "Primary", secondary: "Secondary", tertiary: "Tertiary", legact: "Legendary Actions", legres: "Legendary Resistances" };
  const entries = Object.entries(resources ?? {})
    .filter(([, value]) => value && typeof value === "object" && (value.max !== undefined || value.value !== undefined))
    .map(([key, value]) => ({
      key,
      label: (typeof value.label === "string" && value.label.trim()) || labels[key] || capitalize(key),
      value: finiteNumber(value.value),
      max: finiteNumber(value.max)
    }))
    .filter(entry => entry.max > 0 || entry.value > 0)
    .map(entry => `${entry.label} ${entry.value ?? "—"}/${entry.max ?? "—"}`);
  return entries.join(" • ");
}

const SAFE_RICH_TAGS = new Set([
  "p", "br", "hr", "strong", "em", "b", "i", "u", "s", "del", "sub", "sup",
  "blockquote", "ul", "ol", "li", "h2", "h3", "h4", "h5", "h6", "pre", "code",
  "table", "caption", "thead", "tbody", "tfoot", "tr", "th", "td", "dl", "dt", "dd"
]);
const DISCARD_RICH_TAGS = new Set([
  "script", "style", "template", "iframe", "object", "embed", "form", "input", "select",
  "button", "svg", "math", "link", "meta", "base", "audio", "video", "source", "picture",
  "img", "noscript", "textarea", "canvas"
]);
function maskUnidentifiedReferences(text) {
  return text.replace(/@(UUID|Compendium|Actor|Item|JournalEntry|RollTable|Scene|Macro|Playlist|Cards|Page)\[[^\]\n]{1,2048}\](?:\{[^{}\n]{1,500}\})?/gi,
    "Document reference");
}

function cleanHtml(value, unidentified = false) {
  const raw = typeof value === "string" ? value : typeof value?.value === "string" ? value.value : "";
  if (!raw.trim()) return "";
  if (raw.length > 200_000) return "<p>[Content omitted: length limit]</p>";
  // A template's content is inert; never attach input nodes to a document.
  const source = document.createElement("template");
  source.innerHTML = raw;
  const out = [];
  let nodes = 0;
  function walk(node, depth) {
    if (++nodes > 15_000 || depth > 64) return;
    if (node.nodeType === 3) {
      out.push(escapeHtml(readableFoundryText(unidentified ? maskUnidentifiedReferences(node.nodeValue) : node.nodeValue)));
      return;
    }
    if (node.nodeType !== 1 || node.namespaceURI !== "http://www.w3.org/1999/xhtml") return;
    const tag = node.localName;
    if (DISCARD_RICH_TAGS.has(tag) || node.classList.contains("secret") ||
        node.hasAttribute("data-secret") || node.hasAttribute("hidden") ||
        /^(?:gm|owner|secret|private)$/i.test(node.getAttribute("data-visibility") || "") ||
        node.getAttribute("aria-hidden") === "true") return;
    if (unidentified && (tag === "a" || node.hasAttribute("data-uuid") || node.hasAttribute("data-document-id"))) {
      out.push("Document reference");
      return;
    }
    const safe = SAFE_RICH_TAGS.has(tag);
    if (safe) out.push(`<${tag}>`);
    for (const child of node.childNodes) {
      if (nodes >= 15_000) break;
      walk(child, depth + 1);
    }
    if (safe && tag !== "br" && tag !== "hr") out.push(`</${tag}>`);
  }
  for (const node of source.content.childNodes) {
    if (nodes >= 15_000) break;
    walk(node, 0);
  }
  return out.join("").trim();
}

// Only for output from cleanHtml, never for unsanitized input.
function stripHtml(value) {
  const source = document.createElement("template");
  source.innerHTML = String(value ?? "").replace(/<[^>]+>/g, " ");
  return source.content.textContent.replace(/\s+/g, " ").trim();
}


function renderHeadlineCard(label, value) {
  return `<article class="hero-card"><div class="label">${escapeHtml(label)}</div><div class="value">${escapeHtml(formatDisplayText(value))}</div></article>`;
}

function renderDetailCard(label, value) {
  const rendered = label === "Appearance" ? cleanHtml(value) : escapeHtml(formatDisplayText(value));
  return `<article class="detail-card"><div class="label">${escapeHtml(label)}</div><div class="value">${rendered}</div></article>`;
}

function renderRichListCard(item, pills, description) {
  const pillMarkup = pills.filter(Boolean).map(text => `<span class="pill">${escapeHtml(text)}</span>`).join("");
  const icon = item.img ? renderAssetImage(item.img) : `<div class="fallback">✦</div>`;
  return `
    <article class="list-card">
      <div class="item-icon">${icon}</div>
      <div class="card-main">
        <div class="card-title-row">
          <h3 class="card-title">${escapeHtml(item.name)}</h3>
        </div>
        ${pillMarkup ? `<div class="pill-row">${pillMarkup}</div>` : ""}
        ${item.activities?.length ? `<div class="activity-notes">${escapeHtml(item.activities.join("\n"))}</div>` : ""}
        ${description ? `<div class="description">${description}</div>` : ""}
      </div>
    </article>
  `;
}

function renderCompactCard(item, tooltip, meta = "") {
  const icon = item.img ? renderAssetImage(item.img) : `<div class="fallback">✦</div>`;
  return `
    <article class="compact-card" title="${escapeHtml(tooltip)}">
      <div class="icon-wrap">${icon}</div>
      <div class="name">${escapeHtml(item.name)}</div>
      ${meta ? `<div class="meta">${escapeHtml(meta)}</div>` : ""}
      ${tooltip ? `<details class="card-reading"><summary>Read details</summary><div class="card-reading-text">${escapeHtml(tooltip)}</div></details>` : ""}
    </article>
  `;
}

function renderToolCard(tool) {
  const icon = tool.img ? renderAssetImage(tool.img) : `<div class="fallback">✦</div>`;
  const profText = tool.proficient === null ? "" : formatSkillProficiency(tool.proficient);
  const metaBits = [tool.ability !== "—" ? tool.ability : "", profText,
    finiteNumber(tool.total) !== null ? `Check ${signed(tool.total)}` : "",
    finiteNumber(tool.bonus) ? `Bonus ${signed(tool.bonus)}` :
      typeof tool.bonus === "string" && tool.bonus.trim() && finiteNumber(tool.bonus) === null
        ? `Bonus formula: ${tool.bonus}` : ""].filter(Boolean);
  return `
    <article class="tool-card" title="${escapeHtml(stripHtml(tool.description) || tool.name)}">
      <div class="icon-wrap">${icon}</div>
      <div class="name">${escapeHtml(tool.name)}</div>
      <div class="meta">${escapeHtml(metaBits.join(" • ") || "—")}</div>
      ${tool.description ? `<details class="card-reading"><summary>Read details</summary><div class="card-reading-text">${escapeHtml(stripHtml(tool.description))}</div></details>` : ""}
    </article>
  `;
}

function buildFeatureTooltip(item) {
  const parts = [
    titleCaseFeatureType(item.type),
    item.activation ? `Activation: ${item.activation}` : "",
    item.uses ? `Uses: ${item.uses}` : "",
    stripHtml(item.description)
  ].filter(Boolean);
  return parts.join("\n");
}

function buildSpellTooltip(spell) {
  const parts = [
    spell.school,
    spell.preparationStatus ? `Preparation: ${spell.preparationStatus}` : "",
    spell.preparation ? `Preparation mode: ${capitalize(spell.preparation)}` : "",
    spell.ritual ? "Ritual" : "",
    spell.concentration ? "Concentration" : "",
    spell.activation ? `Activation: ${spell.activation}` : "",
    spell.range ? `Range: ${spell.range}` : "",
    spell.target ? `Target: ${spell.target}` : "",
    spell.duration ? `Duration: ${spell.duration}` : "",
    spell.components ? `Components: ${spell.components}` : "",
    ...(spell.activities ?? []),
    stripHtml(spell.description)
  ].filter(Boolean);
  return parts.join("\n");
}

function buildEffectTooltip(effect) {
  return [effect.source ? `Source: ${effect.source}` : "", stripHtml(effect.description)].filter(Boolean).join("\n");
}

async function buildFeatureSummaryCard(assets, item, fallbackName, fallbackMeta = "") {
  const name = item?.name || documentLabel(fallbackName);
  const description = cleanHtml(item?.system?.description?.value || item?.system?.description || "");
  return {
    name,
    img: item ? await assets.get(item.img) : "",
    tooltip: [fallbackMeta, stripHtml(description)].filter(Boolean).join("\n") || `${fallbackMeta}: ${name}`
  };
}

async function buildFeatureSummaryCollectionCard(assets, items, fallbackName, fallbackMeta = "", options = {}) {
  const docs = Array.isArray(items) ? items : [];
  const first = docs[0] ?? null;
  const name = docs.length ? docs.map(item => item.name).join(" / ") : (fallbackName || "—");
  const description = docs.map(item => cleanHtml(item.system?.description?.value || item.system?.description || "")).filter(Boolean).join("\n\n");
  return {
    name,
    img: docs.length && !(options.hideIconWhenEmpty && name === "—") ? await assets.get(first?.img) : "",
    tooltip: [fallbackMeta, stripHtml(description)].filter(Boolean).join("\n") || `${fallbackMeta}: ${name}`
  };
}

function buildBiographyData(system) {
  const details = system.details ?? {};
  const physicalPairs = [
    ["Age", details.age],
    ["Height", details.height],
    ["Weight", details.weight],
    ["Eyes", details.eyes],
    ["Skin", details.skin],
    ["Hair", details.hair],
    ["Gender", details.gender],
    ["Faith", details.faith],
    ["Appearance", cleanHtml(details.appearance)]
  ].filter(([, value]) => hasContent(value));

  const personalityPairs = [
    ["Personality Traits", details.trait],
    ["Ideals", details.ideal],
    ["Bonds", details.bond],
    ["Flaws", details.flaw]
  ].filter(([, value]) => hasContent(value));

  const backstory = cleanHtml(
    details.biography?.public ?? ""
  );

  return {
    summaryFields: physicalPairs.map(([label, value]) => [label, typeof value === "string" ? value : formatDisplayText(value)]),
    personalityFields: personalityPairs.map(([label, value]) => [label, typeof value === "string" ? value : formatDisplayText(value)]),
    backstory
  };
}

function hasContent(value) {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  return true;
}

function privateItemOrigins(actor) {
  const sources = new Set();
  for (const item of getActorItems(actor)) {
    if (isShareableItem(item)) continue;
    if (typeof item.uuid === "string" && item.uuid) sources.add(item.uuid);
    if (typeof actor.uuid === "string" && actor.uuid && typeof item.id === "string" && item.id) {
      sources.add(`${actor.uuid}.Item.${item.id}`);
    }
  }
  return sources;
}

function isPassiveEffect(effect, privateOrigins = null) {
  if (!effect || effect.active !== true || effect.disabled || effect.isSuppressed ||
      effect.isTemporary || effect.isConcealed || effect.system?.isConcealed || effect.statuses?.size ||
      effect.statuses?.length || effect.type === "condition" || effect.type === "enchantment") return false;
  const item = effect.item ?? (effect.parent?.documentName === "Item" ? effect.parent : null);
  if (item && (!isShareableItem(item) || item.type === "spell")) return false;
  if (typeof effect.origin === "string" && privateOrigins?.size) {
    // Match embedded-item UUID and descendant activity/effect paths without resolving any documents.
    for (let origin = effect.origin; origin; ) {
      if (privateOrigins.has(origin)) return false;
      const dot = origin.lastIndexOf(".");
      if (dot < 0) break;
      origin = origin.slice(0, dot);
    }
  }
  return true;
}

function signed(value) {
  const num = finiteNumber(value);
  if (num === null) return "—";
  return `${num >= 0 ? "+" : ""}${num}`;
}

function resolveAbilitySave(ability) {
  return finiteNumber(ability?.save?.value ?? ability?.save);
}

function resolveSkillMod(skill) {
  return finiteNumber(skill?.total ?? skill?.mod);
}

function resolvePassiveSkill(skill) {
  return finiteNumber(skill?.passive) ?? "—";
}

function formatSkillProficiency(value) {
  const map = {
    0: "No proficiency",
    0.5: "Half proficiency",
    1: "Proficient",
    2: "Expertise"
  };
  return map[value] ?? (value ? `Proficiency x${value}` : "No proficiency");
}

function formatInitiative(init) {
  if (init === null || init === undefined) return "—";
  if (typeof init === "number") return signed(init);
  for (const raw of [init.total, init.value, init.mod]) {
    if (typeof raw !== "number" && typeof raw !== "string") continue;
    if (typeof raw === "string" && !raw.trim()) continue;
    const value = Number(raw);
    if (Number.isFinite(value)) return signed(value);
  }
  return "—";
}

function sortDocuments(a, b) {
  const aSort = Number(a.sort ?? 0);
  const bSort = Number(b.sort ?? 0);
  if (aSort !== bSort) return aSort - bSort;
  return a.name.localeCompare(b.name, game.i18n.lang);
}

function titleCaseFeatureType(value) {
  const map = {
    feat: "Features",
    class: "Classes",
    subclass: "Subclasses",
    background: "Background",
    race: "Species",
    ancestry: "Ancestry"
  };
  return map[value] ?? capitalize(value);
}

function capitalize(value) {
  if (!value && value !== 0) return "—";
  const text = String(value);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function toTitleCase(value) {
  return String(value)
    .split(/\s+/)
    .map(word => word ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : word)
    .join(" ")
    .replace(/'S\b/g, "'s")
    .replace(/\bCant\b/i, "Cant");
}

function localizeConfig(key, dictionary) {
  if (!key) return "";
  const entry = dictionary?.[key];
  if (typeof entry === "string") return entry;
  if (entry?.label) return entry.label;
  return capitalize(key);
}

function localizeAbility(key) {
  const map = CONFIG.DND5E?.abilities ?? {};
  const entry = map?.[key];
  if (typeof entry === "string") return entry;
  if (entry?.label) return entry.label;
  return key ? capitalize(key) : "—";
}

function localizeSkill(key) {
  const map = CONFIG.DND5E?.skills ?? {};
  const entry = map?.[key];
  if (typeof entry === "string") return entry;
  if (entry?.label) return entry.label;
  return capitalize(key);
}

function groupBy(items, getKey) {
  return items.reduce((acc, item) => {
    const key = getKey(item);
    (acc[key] ??= []).push(item);
    return acc;
  }, {});
}

function formatDisplayText(value) {
  if (value === null || value === undefined || value === "") return "—";
  return String(value);
}

function slugify(value) {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
