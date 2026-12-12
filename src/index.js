// src/index.js

import * as Annotator from './C6-Annotator.js';
import * as Gene from './C6-Gene.js';
import * as Oligos from './C6-Oligos.js';
import * as Seq from './C6-Seq.js';
import * as Sim from './C6-Sim.js';
import * as Utils from './C6-Utils.js';
import * as LabPlanner from './labplanner/C6-LabPlanner.js';
import * as Inventory from './models/inventory/inventory.js';
import * as Manage from './models/inventory/manage.js';
import * as Query from './models/inventory/query.js';
import * as IO from './models/inventory/io.js';
import * as Eugene from './verbs/design/eugene.js';

const C6 = {
  ...Annotator,
  ...Gene,
  ...Oligos,
  ...Seq,
  ...Sim,
  ...Utils,
  ...LabPlanner,
  ...Inventory,
  ...Manage,
  ...Query,
  ...IO,
};

// Expose module namespaces for UMD consumers
C6.Inventory = Inventory;
C6.Manage = Manage;
C6.Query = Query;
C6.LabPlanner = LabPlanner;
// NOT spread into the flat namespace: `RULES` as a global `C6.RULES` is a generic word that
// would be the first thing a second constraint layer collided with. A namespace costs one
// `C6.Eugene.` and keeps the name where its lineage is legible.
C6.Eugene = Eugene;
C6.io = IO;            // primary IO namespace
C6.InventoryIO = IO;   // alias for older references

C6.VERSION = '1.0.11';

export default C6;