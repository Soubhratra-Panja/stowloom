# Stowloom

**Will everything fit in one trip?** Enter the inside dimensions of a space, add the boxes you have and replay a suggested packing order.

[**Open the 3D planner →**](https://soubhratra-panja.github.io/stowloom/) · [Sample inventory](inventory.csv) · [Tests](tests.cjs)

[![Studio move, with 20 pieces packed in a 160 × 100 × 95 cm space](preview.jpg)](https://soubhratra-panja.github.io/stowloom/)

## Try it in a minute

1. Open **Examples → Studio move**. The layout fits 20 pieces, weighs 125 kg and uses 64.2% of the cargo bay.
2. Choose **Trunk** under **Compare spaces**. The first load takes 11 pieces. Choose **Plan all trips** to see separate 3D layouts for the rest and export one CSV of all the loading steps.
3. Use **Undo**, then press **Play**. Drag the scene, tap a box or select a row in **Packing order** to check the dimensions and coordinates at that step.
4. Try your own measurements under **Edit space**. Select an item to keep it upright, fix its orientation or leave its top clear.

Choose **Most items** for a long list of parcels or **Most volume** for bulky furniture in boxes. **Deep optimize** tries additional layouts. The six space presets are illustrative and can be edited.

## Keep or share a plan

- The app runs locally in your browser. It needs no account, API key or backend. Changes save to this browser when storage is available.
- **File** exports a JSON plan, spreadsheet-friendly CSV, a PNG of the current view or a printable sequence. Use JSON to keep the space and search settings.
- **Share** puts a copy of the input in the URL fragment. Anyone with the link can read the inventory. Keep private information out of shared plans. Shared copies are independent, and future solver versions may arrange them differently.
- To work offline, download the source archive from GitHub, unzip it and open `index.html`. You can also build one portable HTML file using Node.js.

## Import a spreadsheet

Use the header and units below or download [inventory.csv](inventory.csv). Import replaces the current item list. Undo restores the previous one.

```csv
name,length_cm,width_cm,height_cm,kg,qty,orientation,nothing_on_top
Book crates,40,30,25,9,6,upright,false
Desk lamp,58,30,24,3,1,upright,true
```

Use `any`, `upright` or `fixed`. Dimensions range from 0.1 to 2,000 cm in increments of 0.1 cm. Mass is measured in kilograms to three decimal places. A space limit of 0 disables the weight check. Each plan accepts up to 24 item types and 80 pieces.

## Inside the solver

- [engine.js](engine.js) works in integer millimetres and grams. A set of rectangular tiles partitions the floor. Each tile tracks the top surface and whether it can support another piece. Each placement splits affected tiles.
- Quick search uses 10 combinations of ordering and position scoring. Deep search includes those passes in a total of 36. For up to 40 pieces, some passes keep five competing partial layouts. Ties favor the secondary objective, then lower stacks and placement cost.
- A separate validator checks each placement in sequence. It tests permitted rotations, box counts, space boundaries, collisions, straight-down insertion, full contact area and the total mass limit before displaying the result.
- [scene.js](scene.js) projects the same coordinates onto Canvas, sorts visible surfaces and tests pointer hits against polygons. [worker.js](worker.js) handles the active search on the hosted site, with a main-thread fallback for local files.
- Coordinates use the back-left floor corner as the origin. In the front view X points right, Y toward you and Z up.
- For multiple trips, the planner fills the same space repeatedly, keeping each original piece number. It separates items that are too big or too heavy on their own. It also divides the transportable volume and weight by the matching capacity limits and rounds each result up. The larger of these is a lower bound on trips. Meeting that bound proves the trip count is minimal for those pieces under the model.

**Limits.** The solver uses a heuristic. A missed placement does not prove that a load is impossible. It models rectangular boxes with full, level support and access from above. Real openings, rounded walls, compression, padding, handling space, load distribution and restraints require separate checks.

## Development

Use a current Node.js release with no package installation.

```sh
node --test tests.cjs
node build.cjs
```

The second command creates `stowloom-offline.html`. To serve the multi-file app with the worker enabled, run `python -m http.server 8000` and open [localhost](http://localhost:8000).

The tests include orientation limits, multi-box support, a millimetre gap, mass and volume accounting, corrupted solutions, Unicode sharing, spreadsheet round trips and 70 reproducible mixed inventories.
