importScripts('engine.js');
self.onmessage = ({ data: { plan, deep } }) => {
  try {
    postMessage({ solution: Stow.solve(plan, deep) });
  } catch (e) {
    postMessage({ error: e.message });
  }
};
