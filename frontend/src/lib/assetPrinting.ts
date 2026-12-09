export function printAssetLabels() {
  const cleanup = () => {
    document.body.classList.remove("asset-label-print-mode");
  };

  document.body.classList.add("asset-label-print-mode");
  window.addEventListener("afterprint", cleanup, { once: true });
  window.print();
}
