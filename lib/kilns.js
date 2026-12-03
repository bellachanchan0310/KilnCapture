/* ---------------- Presets ---------------- */

// Interior sizes from the makers' spec sheets and dealer listings (inches converted to cm).
// Many-sided kilns are measured corner to corner, as the makers quote them. `shelf` is the
// maker's shelf where it is known: pots may only stand where the shelf is.
//   Skutt KM-818: 8 sides, 17.5" across, 18" deep; 8-sided shelves 15" x 16" (flat / corner).
//   Skutt KM-1027: 10 sides, 23.4" across, 27" deep; 10-sided half shelves 22" x 10 5/8".
//   L&L e23S: 10 sides, 22.3" across, 18" deep; 20" half-round shelves.
//   Nabertherm Top 60: round, 410 mm across, 450 mm deep; 350 mm round shelves.
//   Rohde TE 75 MCC: round, 470 mm across, 460 mm deep.
//   Nabertherm N 100: 400 x 530 x 460 mm (w x d x h).
export const PRESET_KILNS = [
  { id: "km818", name: "Skutt KM-818", shape: "poly", sides: 8, dia: 44.5, height: 45.7, shelf: { shape: "poly", sides: 8, dia: 40.6 } },
  { id: "km1027", name: "Skutt KM-1027", shape: "poly", sides: 10, dia: 59.4, height: 68.6, shelf: { shape: "poly", sides: 10, dia: 55.9 } },
  { id: "e23s", name: "L&L e23S", shape: "poly", sides: 10, dia: 56.6, height: 45.7, shelf: { shape: "round", dia: 50.8 } },
  { id: "top60", name: "Nabertherm Top 60", shape: "round", dia: 41.0, height: 45.0, shelf: { shape: "round", dia: 35.0 } },
  { id: "te75", name: "Rohde TE 75 MCC", shape: "round", dia: 47.0, height: 46.0 },
  { id: "n100", name: "Nabertherm N 100 (front loader)", shape: "rect", w: 40, d: 53, height: 46 },
];

export const POT_COLORS = ["#C4552D", "#3E6B62", "#8A5A83", "#B8860B", "#5B7A9D", "#A0522D", "#6B8E23", "#996663"];
