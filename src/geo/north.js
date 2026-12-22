/** Which way north is in project axes: {deg: clockwise from project +y, label}. True north once located, grid north with only an anchor. */
export function northOf(geo) {
  const L = geo?.location, a = geo?.anchor;
  if (L) return { deg: a ? (a.rotation_deg || 0) - (L.convergence_deg || 0) : L.orient_deg || 0, label: "True north" };
  if (a) return { deg: a.rotation_deg || 0, label: "Grid north" };
  return { deg: 0, label: "Project north" };
}
