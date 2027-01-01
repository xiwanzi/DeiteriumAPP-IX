export function isPackItem(item) {
  return item.itemId === "tacz:attachment" || item.itemId === "tacz:modern_kinetic_gun";
}

export function matchesTemplate(template, reward) {
  return !reward.templateSnbt && template.itemId === reward.itemId &&
    (template.itemRef || "") === (reward.itemRef || "");
}

export function filterCatalog(catalog, channel, pack, search) {
  const query = search.trim().toLowerCase();
  return catalog.filter(t => {
    const model = isPackItem(t) && !!t.itemRef;
    if (pack && (!model || !t.itemRef.startsWith(pack + ":"))) return false;
    if (!model && (channel === "warzone") !== !!t.itemId?.startsWith("deuterium_pve:weapon_module_")) return false;
    return !query || [t.name, t.itemId, t.itemRef, t.typeLabel].join(" ").toLowerCase().includes(query);
  });
}
