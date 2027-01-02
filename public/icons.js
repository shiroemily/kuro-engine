// Shared inline SVG icon set for KuroEngine UI chrome.
// Replaces emoji tab icons with currentColor line icons that pick up the theme
// accent. Usage: uiIcon('settings') or <span data-ui-icon="settings"></span>.
(function () {
  const PATHS = {
    game: '<path d="M7.5 7.5h9a3.5 3.5 0 0 1 3.4 2.7l1 4.5a2.3 2.3 0 0 1-4 2l-1.6-1.7H8.7l-1.6 1.7a2.3 2.3 0 0 1-4-2l1-4.5A3.5 3.5 0 0 1 7.5 7.5Z"/><path d="M7.5 10.5v3M6 12h3"/><path d="M15.3 11h.01M17.5 12.8h.01" stroke-width="2.4"/>',
    presets: '<path d="M7 3.5h7l3.5 3.5V19a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5Z"/><path d="M14 3.5V7h3.5"/><path d="M8.5 11.5h6M8.5 14.5h6M8.5 17.5h3.5"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>',
    systems: '<path d="M12 3.5 3.5 8 12 12.5 20.5 8 12 3.5Z"/><path d="M3.5 12 12 16.5 20.5 12"/><path d="M3.5 16 12 20.5 20.5 16"/>',
    variables: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3.5 13.5v-10h10l7.1 7.1a2 2 0 0 1 0 2.8Z"/><circle cx="8" cy="8" r="1.3"/>',
    console: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="m7 9.5 3 2.5-3 2.5M12.5 15H17"/>',
    images: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 15-4.5-4.5L7 20"/>',
    swords: '<path d="M4.5 4.5 15 15M19.5 4.5 9 15"/><path d="M4.5 4.5h2.3M4.5 4.5v2.3M19.5 4.5h-2.3M19.5 4.5v2.3"/><path d="m12.8 16.8 4-4M11.2 16.8l-4-4"/><path d="m15 15 3.5 3.5M9 15l-3.5 3.5"/>',
    dice: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01" stroke-width="2.4"/>',
    trash: '<path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l.9 12.2a1.5 1.5 0 0 0 1.5 1.3h6.2a1.5 1.5 0 0 0 1.5-1.3L17.5 7"/><path d="M10.2 11v5.5M13.8 11v5.5"/>',
    copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
    sparkle: '<path d="M12 3.5 13.9 9.6 20 11.5l-6.1 1.9L12 19.5l-1.9-6.1L4 11.5l6.1-1.9L12 3.5Z"/><path d="M18.5 16.5v3M17 18h3"/>'
  };
  const ATTRS = 'class="ui-ico" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" style="vertical-align:-0.14em;flex:none"';

  function uiIcon(name) {
    const body = PATHS[name];
    return body ? `<svg ${ATTRS}>${body}</svg>` : '';
  }

  function hydrateUiIcons(root) {
    (root || document).querySelectorAll('[data-ui-icon]').forEach(el => {
      const html = uiIcon(el.getAttribute('data-ui-icon'));
      if (html) el.innerHTML = html;
    });
  }

  window.uiIcon = uiIcon;
  window.hydrateUiIcons = hydrateUiIcons;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => hydrateUiIcons());
  else hydrateUiIcons();
})();
