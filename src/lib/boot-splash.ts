/** Снимает статичную заставку из index.html, когда React отрисовал приложение. */
export function removeBootSplash(): void {
  const splash = document.getElementById('boot-splash')
  if (splash) splash.remove()
}
