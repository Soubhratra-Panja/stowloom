importScripts('engine.js?v=2');
self.onmessage = ({ data: { plan, deep, multiple } }) => {
  try {
    postMessage({ solution: multiple ? Stow.trips(plan, deep) : Stow.solve(plan, deep) });
  } catch (e) {
    postMessage({ error: e.message });
  }
};
