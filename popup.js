const DEFAULTS = { badges: true, hover: true, delayMin: 3, delayMax: 7, maxPerRun: 50 };
const $ = (id) => document.getElementById(id);

function show(lines) {
  $('out').hidden = false;
  $('out').textContent = [].concat(lines).join('\n');
}

const getSettings = async () => ({ ...DEFAULTS, ...(await chrome.storage.sync.get('litSettings')).litSettings });

async function load() {
  const settings = await getSettings();
  for (const k of ['badges', 'hover']) {
    $(k).checked = settings[k];
    $(k).onchange = async () => chrome.storage.sync.set({ litSettings: { ...(await getSettings()), [k]: $(k).checked } });
  }
  const keys = Object.keys(await chrome.storage.local.get(null));
  const people = keys.filter((k) => /^(n3|p):/.test(k)).length;
  $('cache').textContent = `${people} cached lookups. Follower counts refresh after 3 days, profiles after 14, your connection lists daily.`;
}

$('test').onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  show('Testing… (takes a few seconds)');
  try {
    show(await chrome.tabs.sendMessage(tab.id, { type: 'lit-selftest' }));
  } catch {
    show('Open a linkedin.com tab (reload it if the extension was just installed) and try again.');
  }
};

$('clear').onclick = async () => {
  await chrome.storage.local.clear();
  show('Cache cleared. Reload LinkedIn tabs.');
  load();
};

load();
