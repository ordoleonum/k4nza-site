/* K4NZA Traceability Log: rule data (21 CFR Part 1 Subpart S, FSMA 204). Facts checked Dec 17, 2026.
   Foods: FDA Food Traceability List. Events and columns: 21 CFR 1.1325-1.1350 and FDA's sortable spreadsheet template. */
(function () {
  var FOODS = [
    { id: "cheese", name: "Soft cheeses (not hard cheeses)", eg: "Cottage, cream cheese, ricotta, queso fresco, brie, feta, mozzarella, raw-milk cheeses. Not cheddar, parmesan, frozen or shelf-stable cheese. Grade A cottage cheese is exempt.", group: "Dairy and eggs" },
    { id: "eggs", name: "Shell eggs", eg: "Eggs from domesticated chickens.", group: "Dairy and eggs", eggs: true },
    { id: "nutbutter", name: "Nut butters", eg: "Peanut and tree nut butters. Not soy or seed butters.", group: "Other" },
    { id: "cucumbers", name: "Cucumbers (fresh)", eg: "All varieties.", group: "Produce", produce: true },
    { id: "herbs", name: "Herbs (fresh)", eg: "Parsley, cilantro, basil and others. Dill is exempt.", group: "Produce", produce: true },
    { id: "leafy", name: "Leafy greens (fresh)", eg: "Lettuces, spinach, kale, arugula, chard and others. Not whole-head cabbage. Collards are exempt.", group: "Produce", produce: true },
    { id: "leafycut", name: "Leafy greens (fresh-cut)", eg: "Bagged or chopped single or mixed greens.", group: "Fresh-cut", produce: true },
    { id: "melons", name: "Melons (fresh)", eg: "Cantaloupe, honeydew, watermelon and others.", group: "Produce", produce: true },
    { id: "peppers", name: "Peppers (fresh)", eg: "All varieties.", group: "Produce", produce: true },
    { id: "sprouts", name: "Sprouts (fresh)", eg: "All varieties. Seed records are not covered by this tool yet.", group: "Produce", produce: true },
    { id: "tomatoes", name: "Tomatoes (fresh)", eg: "All varieties.", group: "Produce", produce: true },
    { id: "tropical", name: "Tropical tree fruits (fresh)", eg: "Mango, papaya, guava, lychee, jackfruit, starfruit. Not bananas, pineapple, citrus or avocado.", group: "Produce", produce: true },
    { id: "fruitcut", name: "Fruits (fresh-cut)", eg: "Cut melon, fruit cups and trays.", group: "Fresh-cut", produce: true },
    { id: "vegcut", name: "Vegetables other than leafy greens (fresh-cut)", eg: "Cut onions, peppers, veggie trays.", group: "Fresh-cut", produce: true },
    { id: "finfish", name: "Finfish", eg: "Fresh or frozen tuna, mahi, snapper, grouper, cod, salmon, tilapia, trout. Not catfish.", group: "Seafood" },
    { id: "smokedfish", name: "Smoked finfish", eg: "Cold- and hot-smoked fish.", group: "Seafood" },
    { id: "crustaceans", name: "Crustaceans", eg: "Shrimp, crab, lobster, crayfish.", group: "Seafood" },
    { id: "bivalves", name: "Molluscan shellfish (bivalves)", eg: "Oysters, clams, mussels. Shellfish under the NSSP are exempt.", group: "Seafood" },
    { id: "delisalad", name: "Ready-to-eat deli salads", eg: "Egg, potato, pasta and seafood salads. Not meat salads.", group: "Other" }
  ];

  var ROLES = [
    { id: "farm", name: "Farm or grower", eg: "You grow or raise the food.", events: ["harvest"] },
    { id: "cooler", name: "Cooler", eg: "You cool raw produce before it is packed.", events: ["cool"] },
    { id: "packer", name: "Packer or packinghouse", eg: "You pack raw food for the first time (including farms that pack).", events: ["pack", "ship"] },
    { id: "distributor", name: "Distributor, wholesaler or food hub", eg: "You buy, hold and resell packed food.", events: ["recv", "ship"] },
    { id: "processor", name: "Processor or manufacturer", eg: "You cut, mix, cook or repack food into a new product.", events: ["recv", "xform", "ship"] },
    { id: "retail", name: "Grocery store, restaurant or caterer", eg: "You sell or serve food to consumers.", events: ["recv"] }
  ];

  // Column helpers. A "loc" column expands to the 7 location columns FDA's template uses; "prod" to 6 product columns; "ref" to 4.
  var LOC_COLS = ["Business Name", "Phone Number", "Street Address or Geographic Coordinates", "City", "State or Region", "ZIP or Postal Code", "Country"];
  var PROD_COLS = ["Product Name", "Brand Name (if applicable)", "Commodity (if applicable)", "Variety (if applicable)", "Packaging Size", "Packaging Style"];
  var REF_COLS = ["Reference Document Type", "Reference Document Number", "Reference Document Type2", "Reference Document Number2"];

  // Each event: label, tab (sheet name), cite, fields [key, type, label, opts]. Types: loc, date, qty, uom, text, commodity, variety, prod, tlc, ref.
  // opts.opt = optional; opts.def = default source; opts.send = goes on the record sent to the next party.
  var R = "Location Description for the Immediate Subsequent Recipient (other than a transporter)";
  var EVENTS = {
    harvest: { label: "Harvest", tab: "Harvesting", cite: "21 CFR 1.1325(a)", help: "Log each harvest of an FTL food before it goes to the cooler or packer.",
      fields: [
        ["recipient", "loc", R, { ask: "Who receives it next (cooler or packer)?" }],
        ["commodity", "commodity", "Commodity"], ["variety", "variety", "Variety (if applicable)", { opt: 1 }],
        ["qty", "qty", "Quantity"], ["uom", "uom", "Unit of Measure"],
        ["farm", "loc", "Location Description for the Farm where the Food was Harvested", { def: "own", ask: "Farm where it was harvested" }],
        ["field", "field", "For produce, the name of the field or other growing area", { ask: "Field, block or growing area (or pond/tank for aquaculture)" }],
        ["date", "date", "Harvest Date"], ["ref", "ref", "Reference document"]] },
    cool: { label: "Cool", tab: "Cooling", cite: "21 CFR 1.1325(b)", help: "Log cooling of raw produce that happens before initial packing.",
      fields: [
        ["recipient", "loc", R, { ask: "Who receives it next (usually the packer)?" }],
        ["commodity", "commodity", "Commodity"], ["variety", "variety", "Variety (if applicable)", { opt: 1 }],
        ["qty", "qty", "Quantity"], ["uom", "uom", "Unit of Measure"],
        ["coolLoc", "loc", "Location Description for where the Food was Cooled", { def: "own", ask: "Where it was cooled" }],
        ["date", "date", "Cooling Date"],
        ["farm", "loc", "Location Description for the Farm where the Food was Harvested", { ask: "Farm where it was harvested" }],
        ["ref", "ref", "Reference document"]] },
    pack: { label: "Initial pack", tab: "Initial Packing", cite: "21 CFR 1.1330(a)", creates: "tlc", help: "Log the first time a raw food is packed. This is where the traceability lot code is assigned.",
      fields: [
        ["commodity", "commodity", "Commodity of the food received"], ["variety", "variety", "Variety (if applicable) of the food received", { opt: 1 }],
        ["recvDate", "date", "Receive Date", { ask: "Date you received the raw food" }],
        ["recvQty", "qty", "Quantity of the food received"], ["recvUom", "uom", "Unit of Measure of the food received"],
        ["farm", "loc", "Location Description for the Farm where the Food was Harvested", { ask: "Farm where it was harvested" }],
        ["field", "field", "Name of the field or other growing area (or aquaculture container)", { ask: "Field or growing area name" }],
        ["harvName", "text", "Harvester Business Name", { def: "ownName" }], ["harvPhone", "text", "Harvester Phone Number", { def: "ownPhone" }],
        ["harvDate", "date", "Harvesting Date"],
        ["coolLoc", "loc", "Location Description for where the Food was Cooled (if applicable)", { opt: 1, ask: "Where it was cooled" }],
        ["coolDate", "date", "Cooling Date (if applicable)", { opt: 1 }],
        ["tlc", "tlc", "Traceability Lot Code"],
        ["prod", "prod", "Product Description of the Packed Food", { ask: "Packed product" }],
        ["qty", "qty", "Quantity of Packed Food"], ["uom", "uom", "Unit of Measure of Packed Food"],
        ["packLoc", "loc", "Location Description for where you Initially Packed the Food", { def: "own", ask: "Where you packed it (the lot code source)" }],
        ["tlcRef", "text", "Traceability Lot Code Source Reference (if applicable)", { opt: 1 }],
        ["date", "date", "Initial Packing Date"], ["ref", "ref", "Reference document"]] },
    packx: { label: "Initial pack (from exempt supplier)", tab: "Initial Packing from Exempt", cite: "21 CFR 1.1330(c)", creates: "tlc", alt: "pack", help: "Use when the raw food came from a supplier that is exempt from the rule, such as a small farm.",
      fields: [
        ["commodity", "commodity", "Commodity of the food received"], ["variety", "variety", "Variety (if applicable) of the food received", { opt: 1 }],
        ["recvDate", "date", "Receive Date"], ["recvQty", "qty", "Quantity of the food received"], ["recvUom", "uom", "Unit of Measure of the food received"],
        ["prev", "loc", "Location Description for the Immediate Previous Source (other than a transporter)", { ask: "Who you got it from" }],
        ["tlc", "tlc", "Traceability Lot Code"], ["prod", "prod", "Product Description of the Packed Food", { ask: "Packed product" }],
        ["qty", "qty", "Quantity of Packed Food"], ["uom", "uom", "Unit of Measure of Packed Food"],
        ["packLoc", "loc", "Location Description for where you Initially Packed the Food", { def: "own", ask: "Where you packed it" }],
        ["tlcRef", "text", "Traceability Lot Code Source Reference (if applicable)", { opt: 1 }],
        ["date", "date", "Initial Packing Date"], ["ref", "ref", "Reference document"]] },
    ship: { label: "Ship", tab: "Shipping", cite: "21 CFR 1.1340", uses: "tlc", help: "Log each lot you ship, then print or send the shipping record to the buyer.",
      fields: [
        ["tlc", "lot", "Traceability Lot Code"], ["qty", "qty", "Quantity"], ["uom", "uom", "Unit of Measure"],
        ["prod", "prod", "Product Description"],
        ["recipient", "loc", R, { ask: "Ship to (not the trucking company)" }],
        ["fromLoc", "loc", "Location Description for the Location from which you Shipped the Food", { def: "own", ask: "Shipped from" }],
        ["date", "date", "Shipping Date"],
        ["tlcSrc", "loc", "Location Description for the Traceability Lot Code Source", { ask: "Lot code source (where the lot code was assigned)" }],
        ["tlcRef", "text", "Traceability Lot Code Source Reference", { opt: 1 }],
        ["ref", "ref", "Reference document"]] },
    recv: { label: "Receive", tab: "Receiving", cite: "21 CFR 1.1345(a)", uses: "tlc", help: "Log each FTL lot you receive, using the lot code on the supplier's paperwork.",
      fields: [
        ["tlc", "lotin", "Traceability Lot Code"], ["qty", "qty", "Quantity"], ["uom", "uom", "Unit of Measure"],
        ["prod", "prod", "Product Description"],
        ["prev", "loc", "Location Description for the Immediate Previous Source (other than a transporter)", { ask: "Received from (the shipper, not the trucking company)" }],
        ["recvLoc", "loc", "Location Description for where the Food was Received", { def: "own", ask: "Received at" }],
        ["date", "date", "Date you Received the Food"],
        ["tlcSrc", "loc", "Location Description for the Traceability Lot Code Source", { ask: "Lot code source (from the supplier's paperwork)" }],
        ["tlcRef", "text", "Traceability Lot Code Source Reference", { opt: 1 }],
        ["ref", "ref", "Reference document"]] },
    recvx: { label: "Receive (from exempt supplier)", tab: "Receiving From Exempt", cite: "21 CFR 1.1345(b)", creates: "tlc", alt: "recv", help: "Use when the supplier is exempt and sent no lot code. You assign the lot code.",
      fields: [
        ["tlc", "tlc", "Traceability Lot Code"], ["qty", "qty", "Quantity"], ["uom", "uom", "Unit of Measure"],
        ["prod", "prod", "Product Description"],
        ["prev", "loc", "Location Description for the Immediate Previous Source (other than a transporter)", { ask: "Received from" }],
        ["recvLoc", "loc", "Location Description for where the Food was Received (i.e., the Traceability Lot Code Source)", { def: "own", ask: "Received at" }],
        ["date", "date", "Receive Date"], ["ref", "ref", "Reference document"]] },
    xform: { label: "Transform", tab: "Transformation", cite: "21 CFR 1.1350", creates: "tlc", help: "Log when you cut, mix, cook or repack FTL food into a new product with a new lot code.",
      fields: [
        ["inputs", "inputs", "Food used (one row per lot)"],
        ["tlc", "tlc", "New Traceability Lot Code you assigned to the Food Produced Through Transformation"],
        ["xLoc", "loc", "Location Description for where you Transformed the Food", { def: "own", ask: "Where you transformed it (the lot code source)" }],
        ["tlcRef", "text", "Traceability Lot Code Source Reference (if applicable)", { opt: 1 }],
        ["date", "date", "Transformation Completion Date"],
        ["prod", "prod", "Product Description for the Food Produced through Transformation", { ask: "New product" }],
        ["qty", "qty", "Quantity of the Food Produced through Transformation"], ["uom", "uom", "Unit of Measure for the Food Produced through Transformation"],
        ["ref", "ref", "Reference document"]] }
  };
  var ORDER = ["harvest", "cool", "pack", "packx", "recv", "recvx", "xform", "ship"];

  var UOMS = ["cases", "lbs", "kg", "bins", "cartons", "crates", "bags", "flats", "dozen", "each", "pallets", "totes", "gallons"];
  var REFTYPES = ["Bill of lading", "Invoice", "Packing slip", "Purchase order", "Harvest log", "Production log", "Receiving log", "Advance ship notice", "Work order", "Other"];

  // Exemption check. answers: {foods:[], roles:[], farmSmall, hensUnder3000, directOnly, farmLabeled, retailSmall, buysFromFarm, killStep, transporterOnly, nonprofit}
  // Returns {status:"covered"|"partial"|"exempt"|"none", reasons:[{t, cite, kind}]}
  function exemption(a) {
    var out = { status: "covered", reasons: [] };
    function add(kind, t, cite) { out.reasons.push({ kind: kind, t: t, cite: cite }); }
    var foods = a.foods || [], roles = a.roles || [];
    if (!foods.length) { out.status = "none"; add("exempt", "None of your foods are on the Food Traceability List, so this rule does not apply to them. Check again if you add foods.", "21 CFR 1.1300"); return out; }
    if (a.transporterOnly) { out.status = "exempt"; add("exempt", "Transporters who only move food for others are exempt.", "21 CFR 1.1305(n)"); return out; }
    if (a.nonprofit) { out.status = "exempt"; add("exempt", "Nonprofit food establishments are exempt.", "21 CFR 1.1305(o)"); return out; }
    var hasProduce = foods.some(function (f) { var x = FOODS.filter(function (y) { return y.id === f; })[0]; return x && x.produce; });
    var hasEggs = foods.indexOf("eggs") >= 0;
    var isFarm = roles.indexOf("farm") >= 0;
    var isRetail = roles.indexOf("retail") >= 0;
    var exemptAll = false;
    if (isFarm && a.directOnly) { add("exempt", "Food your farm sells or donates directly to consumers is exempt.", "21 CFR 1.1305(b)"); exemptAll = roles.length === 1; }
    if (isFarm && hasProduce && a.farmSmall) { add("exempt", "Your farm averages $25,000 or less a year in produce sales (3-year average, adjusted for inflation from 2020), so your produce is exempt.", "21 CFR 1.1305(a)(1)(ii)"); }
    if (isFarm && hasEggs && a.hensUnder3000) { add("exempt", "Farms with fewer than 3,000 laying hens are exempt for their shell eggs.", "21 CFR 1.1305(a)(2)"); }
    if (isFarm && a.farmLabeled) { add("exempt", "Food packed on your farm is exempt if its packaging stays intact to the consumer and shows your farm's name, address and phone number.", "21 CFR 1.1305(c)"); }
    if (isRetail && a.retailSmall) { add("exempt", "Retail food establishments and restaurants averaging $250,000 or less a year in food sales (3-year average, adjusted for inflation from 2020) are exempt.", "21 CFR 1.1305(i)"); }
    if (isRetail && a.buysFromFarm) { add("partial", "When you buy straight from a farm, you only need to keep the farm's name and address for 180 days for that food.", "21 CFR 1.1305(j)"); }
    if (a.killStep) { add("partial", "Food you put through a kill step (such as cooking that kills pathogens) needs receiving records and a record of the kill step, but no later records.", "21 CFR 1.1305(d)"); }
    // Decide overall status: exempt if every role/food combination is covered by an exemption.
    var produceOnly = foods.every(function (f) { var x = FOODS.filter(function (y) { return y.id === f; })[0]; return x && x.produce; });
    var eggsOnly = foods.length === 1 && hasEggs;
    if (exemptAll) out.status = "exempt";
    else if (roles.length === 1 && isFarm && ((produceOnly && a.farmSmall) || (eggsOnly && a.hensUnder3000) || a.farmLabeled)) out.status = "exempt";
    else if (roles.length === 1 && isRetail && a.retailSmall) out.status = "exempt";
    else if (out.reasons.length) out.status = "partial";
    if (out.status !== "exempt") add("covered", "Keep the records for each event below for every FTL food you handle, and have a written traceability plan.", "21 CFR 1.1315");
    if (foods.indexOf("sprouts") >= 0) add("note", "Sprouters must also keep seed records. This tool doesn't cover seed records yet; use FDA's sprouter plan example for those.", "21 CFR 1.1330(b)");
    return out;
  }

  function eventsFor(roles, extra) {
    var set = {};
    (roles || []).forEach(function (r) { var x = ROLES.filter(function (y) { return y.id === r; })[0]; if (x) x.events.forEach(function (e) { set[e] = 1; }); });
    (extra || []).forEach(function (e) { set[e] = 1; });
    if (set.pack) set.packx = 1;
    if (set.recv) set.recvx = 1;
    return ORDER.filter(function (e) { return set[e]; });
  }

  window.K4T_DATA = { FOODS: FOODS, ROLES: ROLES, EVENTS: EVENTS, ORDER: ORDER, UOMS: UOMS, REFTYPES: REFTYPES, LOC_COLS: LOC_COLS, PROD_COLS: PROD_COLS, REF_COLS: REF_COLS, exemption: exemption, eventsFor: eventsFor };
})();
