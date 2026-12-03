/* The kiln library: 50 common electric kilns, 25 top loaders and 25 front loaders, offered the
   first time someone sets up their kilns. Lengths in cm (converted from the makers' inches or mm).

   Top loaders are measured as the makers quote them: many-sided chambers corner to corner,
   round ones across. Front loaders are boxes: `w` across the door, `d` from the door to the
   back wall, `height` floor to roof.

   Beyond the size, each entry records what matters for loading and even firing:
     heated        where the elements are: "walls" (all round, top loaders), or for a box kiln
                   which of "left", "right", "back", "door", "floor"; also "lid" / "floor" on
                   top loaders that heat there. null when we could not confirm it.
     elements      a short note on the element set-up
     thermocouples { count, note }: count null when it depends on the zone set-up
     maxC          maximum firing temperature, °C
     shelf         the maker's shelf, where confirmed ({ shape, dia, sides?, kind: "full" | "half" })

   Sources: the makers' spec sheets and catalogues (Skutt 2013 ceramic kiln catalogue and model
   pages, L&L Easy-Fire and eFL spec sheets, Nabertherm Top / N / N-E tables, Rohde KE pages,
   Paragon, Olympic, Evenheat and Potterycrafts listings) and dealer listings (Sheffield
   Pottery, The Ceramic Shop, Kiln Frog, Bath Potters). Sizes differ slightly between sources
   and model years; the app tells users to check their manual. */

const inch = (x) => Math.round(x * 2.54 * 10) / 10;

const SKUTT_TC = { count: 1, note: "1 type K thermocouple; 3-zone control (3 thermocouples) is an option" };
const SKUTT_ZONE_TC = { count: 1, note: "1 type K thermocouple; 3-zone upgrade available for this model" };
const LL_TC = { count: null, note: "Zone control standard: one thermocouple per zone, in protection tubes" };
const ONE_TC = { count: 1, note: "1 thermocouple; multi-zone control is an option" };
const NAB_TC = { count: 1, note: "1 thermocouple (type S)" };
const ROHDE_TC = { count: 1, note: "1 thermocouple (type S)" };

const top = (o) => ({ loading: "top", heated: ["walls"], ...o });
const front = (o) => ({ loading: "front", shape: "rect", ...o });

const skutt = (id, model, sides, across, h, extra = {}) => top({
  id, brand: "Skutt", model, shape: "poly", sides, dia: inch(across), height: inch(h), maxC: 1288,
  elements: "Wall elements in every ring", thermocouples: SKUTT_TC, ...extra,
});
const ll = (id, model, sides, across, h, extra = {}) => top({
  id, brand: "L&L", model, shape: "poly", sides, dia: inch(across), height: inch(h), maxC: 1288,
  elements: "Wall elements in hard ceramic holders", thermocouples: LL_TC, ...extra,
});

export const TOP_LOADERS = [
  skutt("km714", "KM-714", 7, 14, 13.5, { maxC: 1260 }),
  skutt("km818", "KM-818", 8, 17.5, 18, { shelf: { shape: "poly", sides: 8, dia: inch(16), kind: "full" } }),
  skutt("km822", "KM-822", 8, 17.5, 22, { shelf: { shape: "poly", sides: 8, dia: inch(16), kind: "full" } }),
  skutt("km1018", "KM-1018", 10, 23.38, 18, { shelf: { shape: "poly", sides: 10, dia: inch(22), kind: "half" } }),
  skutt("km1022", "KM-1022", 10, 23.38, 22, { shelf: { shape: "poly", sides: 10, dia: inch(22), kind: "half" } }),
  skutt("km1027", "KM-1027", 10, 23.38, 27, { shelf: { shape: "poly", sides: 10, dia: inch(22), kind: "half" }, thermocouples: SKUTT_ZONE_TC }),
  skutt("km1222", "KM-1222", 12, 28, 22),
  skutt("km1227", "KM-1227", 12, 28, 27, { maxC: 1260, thermocouples: SKUTT_ZONE_TC }),
  skutt("km1231", "KM-1231PK", 12, 28, 31),
  ll("e18s", "e18S Easy-Fire", 8, 17.5, 18),
  ll("e23s", "e23S Easy-Fire", 10, 22.3, 18, { shelf: { shape: "round", dia: inch(20), kind: "half" } }),
  ll("e23t", "e23T Easy-Fire", 10, 22.3, 27, { shelf: { shape: "round", dia: inch(20), kind: "half" } }),
  ll("e28s", "e28S Easy-Fire", 12, 28, 18),
  ll("e28t", "e28T Easy-Fire", 12, 28, 27),
  top({ id: "tnf27", brand: "Paragon", model: "TnF-27-3", shape: "poly", sides: 12, dia: inch(28), height: inch(22.25), maxC: 1288,
    heated: ["walls", "lid", "floor"], elements: "Wall elements plus elements in the lid and floor (TnF = top and floor)", thermocouples: ONE_TC }),
  top({ id: "tnf82", brand: "Paragon", model: "TnF-82-3", shape: "poly", sides: 8, dia: inch(16.5), height: inch(22.25), maxC: 1288,
    heated: ["walls", "lid", "floor"], elements: "Wall elements plus elements in the lid and floor (TnF = top and floor)", thermocouples: ONE_TC }),
  top({ id: "oly2327", brand: "Olympic", model: "2327HE", shape: "poly", sides: 10, dia: inch(23.375), height: inch(27), maxC: 1288,
    elements: "Wall elements", thermocouples: ONE_TC }),
  top({ id: "oly2827", brand: "Olympic", model: "2827HE", shape: "poly", sides: 12, dia: inch(28.25), height: inch(27), maxC: 1288,
    elements: "Wall elements", thermocouples: ONE_TC }),
  top({ id: "ehf2327", brand: "Evenheat", model: "HF 2327", shape: "poly", sides: 10, dia: inch(23.5), height: inch(27), maxC: 1288,
    elements: "Wall elements", thermocouples: ONE_TC }),
  top({ id: "erm2322", brand: "Evenheat", model: "RM II 2322", shape: "poly", sides: 10, dia: inch(23.5), height: inch(22), maxC: 1260,
    elements: "Wall elements", thermocouples: ONE_TC }),
  top({ id: "top45", brand: "Nabertherm", model: "Top 45", shape: "round", dia: 41, height: 34, maxC: 1320,
    elements: "Elements all round the wall", thermocouples: NAB_TC }),
  top({ id: "top60", brand: "Nabertherm", model: "Top 60", shape: "round", dia: 41, height: 45, maxC: 1320,
    shelf: { shape: "round", dia: 35, kind: "full" }, elements: "Elements all round the wall", thermocouples: NAB_TC }),
  top({ id: "top80", brand: "Nabertherm", model: "Top 80", shape: "round", dia: 48, height: 46, maxC: 1320,
    elements: "Elements all round the wall", thermocouples: NAB_TC }),
  top({ id: "top100", brand: "Nabertherm", model: "Top 100", shape: "round", dia: 48, height: 57, maxC: 1320,
    elements: "Elements all round the wall", thermocouples: NAB_TC }),
  top({ id: "te75", brand: "Rohde", model: "TE 75 MCC", shape: "round", dia: 47, height: 46, maxC: 1320,
    elements: "Elements all round the wall", thermocouples: ROHDE_TC }),
];

const nabE2 = (id, model, w, d, h) => front({ id, brand: "Nabertherm", model, w, d, height: h, maxC: 1300,
  heated: ["left", "right"], elements: "Elements set in grooves in both side walls", thermocouples: NAB_TC });
const nabE3 = (id, model, w, d, h) => front({ id, brand: "Nabertherm", model, w, d, height: h, maxC: 1300,
  heated: ["left", "right", "floor"], elements: "Elements in both side walls and the floor", thermocouples: NAB_TC });
const nab5 = (id, model, w, d, h) => front({ id, brand: "Nabertherm", model, w, d, height: h, maxC: 1300,
  heated: ["left", "right", "back", "door", "floor"], elements: "Elements in the side walls, back wall, door and floor", thermocouples: NAB_TC });
const rohdeB = (id, model, w, d, h) => front({ id, brand: "Rohde", model, w, d, height: h, maxC: 1280,
  heated: ["left", "right", "floor"], elements: "Elements in both side walls and the floor", thermocouples: ROHDE_TC });
const rohde5 = (id, model, w, d, h, maxC = 1300) => front({ id, brand: "Rohde", model, w, d, height: h, maxC,
  heated: ["left", "right", "back", "door", "floor"], elements: "Elements in the side walls, back wall, door and floor", thermocouples: ROHDE_TC });
const olyFL = (id, model, w, d, h) => front({ id, brand: "Olympic", model, w: inch(w), d: inch(d), height: inch(h), maxC: 1288,
  heated: ["left", "right", "back", "door"], elements: "Wall elements and elements in the door", thermocouples: ONE_TC });
const efl = (id, model, w, d, h) => front({ id, brand: "L&L", model, w: inch(w), d: inch(d), height: inch(h), maxC: 1288,
  heated: ["left", "right", "back"], elements: "Elements on the sides and back, none in the door",
  thermocouples: { count: null, note: "One type K thermocouple per zone, in mullite tubes" } });

export const FRONT_LOADERS = [
  nabE2("n40e", "N 40 E", 35, 33, 35),
  nabE2("n70e", "N 70 E", 40, 38, 45),
  nabE2("n100e", "N 100 E", 46, 44, 50),
  nabE3("n140e", "N 140 E", 45, 58, 57),
  nabE3("n210e", "N 210 E", 50, 58, 70),
  nabE3("n280e", "N 280 E", 52, 58, 89),
  nab5("n100", "N 100", 40, 53, 46),
  nab5("n150", "N 150", 45, 53, 59),
  nab5("n200", "N 200", 47, 53, 78),
  rohdeB("ke65b", "KE 65 B", 38, 38, 45),
  rohdeB("ke105b", "KE 105 B", 45, 41, 57),
  rohdeB("ke130b", "KE 130 B", 45, 45, 64),
  rohde5("ke100s", "KE 100 S", 41, 47, 53, 1290),
  rohde5("ke100n", "KE 100 N", 41, 48, 53),
  rohde5("ke200n", "KE 200 N", 46, 64, 68),
  efl("efl1626", "eFL1626", 17, 26, 26),
  efl("efl2626", "eFL2626", 26, 26, 26),
  efl("efl2635", "eFL2635", 26, 26, 35),
  front({ id: "dragon24", brand: "Paragon", model: "Dragon 24", w: inch(24), d: inch(24), height: inch(27), maxC: 1288,
    heated: ["left", "right", "back"], elements: "Side and back elements in recessed grooves; door elements on some versions", thermocouples: ONE_TC }),
  olyFL("fl45e", "FL4.5E", 18, 18, 24),
  olyFL("fl8e", "FL8E", 24, 24, 24),
  olyFL("fl12e", "FL12E", 24, 24, 36),
  olyFL("fl20e", "FL20E", 28, 28, 45),
  olyFL("fl24e", "FL24E", 34, 34, 36),
  front({ id: "hw90", brand: "Potterycrafts", model: "Heatworker 90", w: 42, d: 40, height: 55, maxC: 1320,
    heated: null, elements: "Open (tubed) elements on support tubes", thermocouples: { count: 1, note: "1 thermocouple" } }),
];

export const KILN_LIBRARY = [...TOP_LOADERS, ...FRONT_LOADERS].map((k) => ({ ...k, name: `${k.brand} ${k.model}` }));

export const libraryKiln = (id) => KILN_LIBRARY.find((k) => k.id === id) || null;

const SIDE_NAMES = { walls: "walls", lid: "lid", floor: "floor", left: "left", right: "right", back: "back", door: "door" };

// "Heated from: left, right, back" style summary
export function heatedLabel(k) {
  if (!k.heated) return "Element layout not confirmed: check your manual";
  if (k.loading === "top" || k.heated.includes("walls")) return k.heated.map((s) => SIDE_NAMES[s]).join(", ").replace(/^walls/, "Walls all round");
  return `${k.heated.length} sides: ${k.heated.map((s) => SIDE_NAMES[s]).join(", ")}`;
}

export const loadingLabel = (k) => (k.loading === "front" ? "Front loader" : "Top loader");
