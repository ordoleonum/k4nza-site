/* Example property preloaded in the CAM Reconciler. Fictional names and numbers. */
(function (root) {
  'use strict';
  function example() {
    return {
      app: 'k4nza-cam', version: 1, propertyId: 'example-maple-crossing',
      property: {
        name: 'Maple Crossing Center', address: '1200 Example Pkwy, Anytown, KS 66000', year: 2026,
        leasableSf: 12000, occupancyPct: 92, budgetIncreasePct: 3,
        landlord: { name: 'Maple Crossing Partners LLC', address: 'PO Box 100, Anytown, KS 66000', email: 'office@example.com', phone: '(555) 010-0100' },
        statementNote: 'This statement reconciles the estimated operating expenses you paid during the year with the actual expenses, under your lease. Please pay any balance due within 30 days. A credit will be applied to your next rent payment. Questions? Contact us at the address above.',
        groups: [
          { id: 'cam', name: 'Common area maintenance', capped: true },
          { id: 'tax', name: 'Real estate taxes', capped: false },
          { id: 'ins', name: 'Insurance', capped: false }
        ]
      },
      tenants: [
        { id: 't1', name: 'Bean There Coffee', suite: '101', sf: 1500, shareMethod: 'prorata', groups: ['cam', 'tax', 'ins'],
          grossUpPct: 95, adminFeePct: 10, adminGroups: ['cam'], estimatesPaid: 11400, base: { type: 'none' }, cap: { type: 'none' }, adjustments: [] },
        { id: 't2', name: 'Bright Smile Dental', suite: '102-103', sf: 3000, shareMethod: 'prorata', groups: ['cam', 'tax', 'ins'],
          grossUpPct: 95, adminFeePct: 10, adminGroups: ['cam'], estimatesPaid: 22800, base: { type: 'none' },
          cap: { type: 'noncumulative', pct: 5, priorAmount: 10400 }, excludeLines: ['x8'], adjustments: [] },
        { id: 't3', name: 'Happy Tails Pet Supply', suite: '104', sf: 2500, start: '2026-04-01', shareMethod: 'prorata', groups: ['cam', 'tax', 'ins'],
          grossUpPct: 95, adminFeePct: 10, adminGroups: ['cam'], estimatesPaid: 15300, base: { type: 'none' }, cap: { type: 'none' }, adjustments: [] },
        { id: 't4', name: 'Prairie Insurance Agency', suite: '201', sf: 4040, shareMethod: 'prorata', groups: ['tax', 'ins'],
          grossUpPct: 0, adminFeePct: 0, adminGroups: [], estimatesPaid: 1200,
          base: { type: 'baseYear', amounts: { tax: 21000, ins: 6800 } }, cap: { type: 'none' },
          adjustments: [{ note: 'Credit for parking lot closure (Aug)', amount: -150 }] }
      ],
      expenses: [
        { id: 'x1', desc: 'Green Lawn LLC · Landscaping contract', amount: 14400, group: 'cam', variable: false, controllable: true },
        { id: 'x2', desc: 'Polar Plow · Snow and ice removal', amount: 6850, group: 'cam', variable: false, controllable: false },
        { id: 'x3', desc: 'Sparkle Janitorial · Common area cleaning', amount: 7200, group: 'cam', variable: true, controllable: true },
        { id: 'x4', desc: 'Evergy · Parking lot lighting', amount: 4980, group: 'cam', variable: true, controllable: false },
        { id: 'x5', desc: 'City Water · Irrigation and common water', amount: 2310, group: 'cam', variable: true, controllable: false },
        { id: 'x6', desc: 'Ace Sweeping · Parking lot sweeping', amount: 3600, group: 'cam', variable: false, controllable: true },
        { id: 'x7', desc: 'Repairs · Parking lot patching and striping', amount: 4125, group: 'cam', variable: false, controllable: true },
        { id: 'x8', desc: 'WasteCo · Trash service', amount: 5040, group: 'cam', variable: true, controllable: true },
        { id: 'x9', desc: 'Property management fee', amount: 9600, group: 'cam', variable: true, controllable: true },
        { id: 'x10', desc: 'Johnson County Treasurer · 2026 real estate taxes', amount: 22850, group: 'tax', variable: false, controllable: false },
        { id: 'x11', desc: 'Heartland Mutual · Property and liability insurance', amount: 7420, group: 'ins', variable: false, controllable: false },
        { id: 'x12', desc: 'ABC Roofing · Roof replacement, building B', amount: 38500, group: 'cam', variable: false, controllable: true, excluded: true, flag: 'capital item (check the lease)' },
        { id: 'x13', desc: 'Summit Realty · Leasing commission, suite 104', amount: 6200, group: 'cam', variable: false, controllable: true, excluded: true, flag: 'leasing commission' }
      ]
    };
  }
  root.CamExample = example;
})(this);
