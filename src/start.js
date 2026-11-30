if (typeof window !== 'undefined' && !window.__TEST__) {
  if (window.THREE && THREE.OrbitControls && THREE.EffectComposer && THREE.UnrealBloomPass) startApp();
  else document.getElementById('hint').textContent = 'The 3D library did not load. Check your connection and reload the page.';
}
