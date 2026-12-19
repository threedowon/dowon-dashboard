// Purchase allocations are always stored in individual units, including pack surplus.
export function purchasedQuantity(records, projectId, itemId) {
  return records.filter(r => !r.cancelledAt).reduce((sum, r) => sum + r.lines
    .filter(l => l.projectId === projectId && l.itemId === itemId)
    .reduce((n, l) => n + l.quantity, 0), 0);
}

export function aggregatePurchases(projects, records) {
  const groups = new Map();
  for (const project of projects) for (const item of project.data.items) {
    const requested = project.data.people.reduce((n, p) => n + (project.data.quantities[p.id + ':' + item.id] || 0), 0);
    const purchased = purchasedQuantity(records, project.id, item.id);
    const remaining = Math.max(0, requested - purchased);
    // No URL means identity cannot be verified across projects. Never guess by name alone.
    const key = JSON.stringify([item.name.trim(), item.detail.trim(), item.link.trim(), item.packSize || 1,
      item.link ? '' : project.id + ':' + item.id]);
    if (!groups.has(key)) groups.set(key, {key, item, requested:0, purchased:0, remaining:0, allocations:[]});
    const row = groups.get(key);
    row.requested += requested; row.purchased += purchased; row.remaining += remaining;
    row.allocations.push({projectId:project.id, projectName:project.name, itemId:item.id, requested, purchased, remaining});
  }
  return [...groups.values()];
}

export function draftPurchaseLines(rows) {
  return rows.flatMap(row => {
    const allocations = row.allocations.filter(a => a.remaining > 0);
    const pack = row.item.packSize || 1;
    const extra = Math.ceil(row.remaining / pack) * pack - row.remaining;
    return allocations.map((a, index) => ({...a, name:row.item.name, detail:row.item.detail,
      packSize:pack, key:row.key, quantity:a.remaining + (index === allocations.length - 1 ? extra : 0)}));
  });
}
