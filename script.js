/* =====================================================================
   IT JOB LOG - BEHAVIOUR (script.js)
   =====================================================================
   All the JavaScript lives here.

   How data moves:
     Sign in      -> login() in Code.gs        -> a session token comes back
     Every action -> a function in Code.gs     -> the token is sent along with it
     Page opens   -> getInit() in Code.gs      -> all jobs, people, lists and settings

   The page keeps a copy of all the data in memory (the variable S) so that
   searching, filtering and the summary are instant.
   ===================================================================== */

// ---------------------------------------------------------------------
// THE SETTING THAT CONNECTS THE PAGE TO THE BACKEND
// This is the web app address from Apps Script (Deploy > Manage deployments).
// Only change it if you create a brand-new deployment, which gives a new address.
// ---------------------------------------------------------------------
var API_URL = 
'https://script.google.com/macros/s/AKfycbx0drpuG3EtrTOy_7mW8fRFquB1Oia6voKS_XGdU2QPzzIClUZ_v-BQVeY_qYOHhzO07Q/exec';

// How long to wait for the server before giving up (milliseconds).
// The first request after a quiet spell can take a few seconds.
var TIMEOUT_MS = 45000;


/* =====================================================================
   1. SETTINGS AND STATE
   ===================================================================== */

// The status that means "finished". Must match the name in the Config tab
// and RESOLVED in Code.gs.
var RESOLVED = 'Resolved';

// Colour for each status (colours are defined in style.css). Any other
// status name you add in Config shows in grey.
var COLORS = {
  'Open': 'var(--open)',
  'In progress': 'var(--prog)',
  'Resolved': 'var(--done)'
};

// How many jobs the History tab shows at first (and each time you press "Show more")
var PAGE_SIZE = 50;

// Minimum password length (the server checks this too)
var MIN_PASSWORD = 8;

// S holds the data loaded from the Sheet.
// cats = [{ name: 'System Unit', details: ['Hard Drives', 'RAM', ...] }, ...]
var S = { user: null, cats: [], statuses: [], departments: [], staff: [], jobs: [], today: '' };

var token = '';               // session token from the last sign-in
var staffMap = {};            // staff by lower-case name, for quick department lookups
var status = '';              // status currently selected in the form
var histLimit = PAGE_SIZE;    // how many history rows are currently shown
var PEOPLE = { max: 6, people: [] };   // the people with access (People screen)


/* =====================================================================
   2. SMALL HELPERS
   ===================================================================== */

// Shortcut: $('save') means document.getElementById('save')
function $(id) {
  return document.getElementById(id);
}

// Makes text safe to put inside HTML (so a "<" typed in an issue cannot break the page)
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

// Remember small things on this device (the session token and last name).
// store('key') reads, store('key', 'value') saves.
// If this device is shared by several people, change localStorage to sessionStorage
// below: you then sign in again each time the tab is closed.
function store(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch (e) { /* storage not available: ignore */ }
  return null;
}

// Shows the small pop-up message at the bottom. Pass true as 2nd value for a red error.
function toast(msg, isErr) {
  var t = $('toast');
  t.textContent = msg;
  t.className = 'toast show' + (isErr ? ' err' : '');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(function () { t.className = 'toast'; }, isErr ? 5000 : 2200);
}

// Plain-English text from a server error.
function errText(e) {
  return (e && e.message) ? e.message.replace(/^Error:\s*/, '') : 'Something went wrong. Try again.';
}

function fail(e) {
  toast(errText(e), true);
}

// Date and time parts of a job. The server sends "2026-10-07 09:14".
function jDate(j) { return j.created.slice(0, 10); }
function jTime(j) { return j.created.slice(11); }

// "Software: SAP", "System Unit: RAM", or just "Printer"
function catLabel(j) {
  return j.category + (j.detail ? ': ' + j.detail : '');
}

// Colour for a status
function statusColor(s) {
  return COLORS[s] || 'var(--muted)';
}

// Department of a person (from the Staff tab), or ''
function deptOf(name) {
  var s = staffMap[String(name).toLowerCase()];
  return s ? s.dept : '';
}

function buildMaps() {
  staffMap = {};
  S.staff.forEach(function (s) { staffMap[s.name.toLowerCase()] = s; });
}

// The category object for a kind of problem, or null
function findCat(name) {
  for (var i = 0; i < S.cats.length; i++) if (S.cats[i].name === name) return S.cats[i];
  return null;
}

// <option> tags for a list, with an optional first "Choose..." option
function options(list, placeholder) {
  var html = placeholder ? '<option value="">' + esc(placeholder) + '</option>' : '';
  return html + list.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('');
}


/* =====================================================================
   3. TALKING TO THE SERVER
   ===================================================================== */

// call('functionName', [arguments], onSuccess, onFailure)
// Sends a request to Code.gs over the internet and gives the answer to onSuccess.
// If the session has run out, sends the person back to sign in.
//
// Note: the request is sent as plain text (not application/json) on purpose.
// That is what lets a page on GitHub talk to Apps Script without being blocked.
var notConnected = API_URL.indexOf('PASTE_') !== -1;

function call(name, args, ok, bad) {
  var failure = function (message) {
    if (message.indexOf('SESSION_EXPIRED') !== -1) { showLogin('Your session expired. Sign in again.'); return; }
    if (message.indexOf('PASSWORD_CHANGE_REQUIRED') !== -1) { showScreen('pw'); return; }
    var err = { message: message };
    if (bad) bad(err); else fail(err);
  };

  if (notConnected) { failure('This page is not connected yet. Paste your web app address into API_URL at the top of script.js.'); return; }

  var controller = window.AbortController ? new AbortController() : null;
  var timer = setTimeout(function () { if (controller) controller.abort(); }, TIMEOUT_MS);

  fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ fn: name, args: args }),
    signal: controller ? controller.signal : undefined
  })
    .then(function (r) { return r.json(); })
    .then(function (res) {
      clearTimeout(timer);
      if (res && res.ok) ok(res.data);
      else failure((res && res.error) || 'Something went wrong. Try again.');
    }, function () {
      clearTimeout(timer);
      failure('Could not reach the server. Check your internet connection and try again.');
    });
}

// Same as call(), but sends the session token as the first argument.
function authCall(name, args, ok, bad) {
  call(name, [token].concat(args), ok, bad);
}


/* =====================================================================
   4. SCREENS: SIGN IN, CHOOSE YOUR OWN PASSWORD, APP
   ===================================================================== */

// Shows one screen ('boot', 'login', 'pw' or 'app') and hides the others.
function showScreen(name) {
  ['boot', 'login-view', 'pw-view', 'app-view'].forEach(function (id) {
    $(id).hidden = (id !== (name === 'boot' ? 'boot' : name + '-view'));
  });
}

function showLogin(msg) {
  token = '';
  store('itlog.token', '');
  S = { user: null, cats: [], statuses: [], departments: [], staff: [], jobs: [], today: '' };
  $('lg-msg').textContent = msg || '';
  $('lg-pass').value = '';
  $('lg-user').value = store('itlog.user') || '';
  $('signin-form').hidden = false;       // always open on the sign-in form
  $('signup-form').hidden = true;
  showScreen('login');
  ($('lg-user').value ? $('lg-pass') : $('lg-user')).focus();

  // Show the "Sign up" link only while a founder still has not signed up
  $('go-signup').hidden = true;
  call('signUpOpen', [], function (open) { $('go-signup').hidden = !open; }, function () {});
}

// When the page opens: if a token is saved on this device, try to use it.
token = store('itlog.token') || '';
if (notConnected) {
  showLogin('This page is not connected yet. Paste your web app address into API_URL at the top of script.js.');
  $('lg-btn').disabled = true;
} else if (token) {
  loadData();
} else {
  showLogin('');
}

// Sign in
function doLogin() {
  var username = $('lg-user').value.trim();
  var password = $('lg-pass').value;
  if (!username || !password) { $('lg-msg').textContent = 'Enter your name and password.'; return; }
  var btn = $('lg-btn');
  btn.disabled = true;
  $('lg-msg').textContent = '';
  call('login', [username, password], function (r) {
    btn.disabled = false;
    token = r.token;
    store('itlog.token', token);
    store('itlog.user', username);
    $('lg-pass').value = '';
    loadData();     // if a new password is needed, loadData shows that screen
  }, function (e) {
    btn.disabled = false;
    $('lg-msg').textContent = errText(e);
    $('lg-pass').value = '';
  });
}
$('lg-btn').onclick = doLogin;
$('lg-pass').addEventListener('keydown', function (e) { if (e.key === 'Enter') doLogin(); });
$('lg-user').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('lg-pass').focus(); });

// Ask the server for everything, then build the app (or show the new-password screen).
function loadData() {
  showScreen('boot');
  authCall('getInit', [], function (d) {
    if (d.user.mustChange) { S.user = d.user; showScreen('pw'); $('pw-old').focus(); return; }
    S.user = d.user; S.cats = d.categories; S.statuses = d.statuses; S.departments = d.departments;
    S.staff = d.staff; S.jobs = d.jobs; S.today = d.today;
    startApp();
  }, function (e) {
    showLogin('Could not load the data. ' + errText(e));
  });
}

// Builds all the buttons and lists once the data is here.
function startApp() {
  buildMaps();
  buildForm();
  buildFilters();
  fillLists();
  refreshLists();
  $('avatar').textContent = S.user.name.charAt(0).toUpperCase();
  $('acctName').textContent = 'Signed in as ' + S.user.name;
  showScreen('app');
  showTab('log');
}

// --- Sign up (the two founders, day one only) ---
// Switches between the sign-in form and the sign-up form.
function showSignup(on) {
  $('signin-form').hidden = on;
  $('signup-form').hidden = !on;
  $('su-msg').textContent = '';
  $('lg-msg').textContent = '';
  (on ? $('su-user') : $('lg-user')).focus();
}
$('go-signup').onclick = function () { showSignup(true); };
$('go-signin').onclick = function () { showSignup(false); };

// Sends the sign-up form to signUp() in Code.gs. On success the person is signed in.
function doSignup() {
  var name = $('su-user').value.trim(), p1 = $('su-pass').value, p2 = $('su-pass2').value;
  var msg = $('su-msg'), btn = $('su-btn');
  msg.textContent = '';
  if (!name || !p1) { msg.textContent = 'Fill in all the boxes.'; return; }
  if (p1.length < MIN_PASSWORD) { msg.textContent = 'The password must be at least ' + MIN_PASSWORD + ' characters.'; return; }
  if (p1 !== p2) { msg.textContent = 'The two passwords do not match.'; return; }
  btn.disabled = true;
  call('signUp', [name, p1], function (r) {
    btn.disabled = false;
    ['su-user', 'su-pass', 'su-pass2'].forEach(function (id) { $(id).value = ''; });
    token = r.token;
    store('itlog.token', token);
    store('itlog.user', r.name);
    loadData();
  }, function (e) {
    btn.disabled = false;
    msg.textContent = errText(e);
  });
}
$('su-btn').onclick = doSignup;
$('su-pass2').addEventListener('keydown', function (e) { if (e.key === 'Enter') doSignup(); });

// --- Change password (first sign-in screen and the Account tab) ---
// prefix = 'pw' or 'ac' (the start of the ids in index.html)
function submitPassword(prefix, forced) {
  var old = $(prefix + '-old').value, n1 = $(prefix + '-new').value, n2 = $(prefix + '-new2').value;
  var msg = $(prefix + '-msg'), btn = $(prefix + '-btn');
  msg.textContent = '';
  if (!old || !n1) { msg.textContent = 'Fill in all the boxes.'; return; }
  if (n1.length < MIN_PASSWORD) { msg.textContent = 'The new password must be at least ' + MIN_PASSWORD + ' characters.'; return; }
  if (n1 !== n2) { msg.textContent = 'The two new passwords do not match.'; return; }
  btn.disabled = true;
  authCall('changePassword', [old, n1], function () {
    btn.disabled = false;
    [prefix + '-old', prefix + '-new', prefix + '-new2'].forEach(function (id) { $(id).value = ''; });
    if (forced) loadData(); else toast('Password changed.');
  }, function (e) {
    btn.disabled = false;
    msg.textContent = errText(e);
  });
}
$('pw-btn').onclick = function () { submitPassword('pw', true); };
$('ac-btn').onclick = function () { submitPassword('ac', false); };

// Sign out
function signOut() {
  var done = function () { showLogin(''); };
  call('logout', [token], done, done);
}
$('logout').onclick = signOut;
$('pw-out').onclick = signOut;


/* =====================================================================
   5. BUILDING THE FORM CONTROLS
   ===================================================================== */

// Department list, kind-of-problem list and status buttons for the Log a job form.
function buildForm() {
  $('dept').innerHTML = options(S.departments, 'Choose a department');
  $('kind').innerHTML = options(S.cats.map(function (c) { return c.name; }), 'Choose the kind of problem');
  $('partWrap').hidden = true;

  // Status buttons. "Resolved" is pre-selected because most jobs are quick fixes
  // logged after the fact.
  status = S.statuses.indexOf(RESOLVED) > -1 ? RESOLVED : S.statuses[0];
  var html = '';
  S.statuses.forEach(function (s) {
    html += '<button type="button" class="chip' + (s === status ? ' on' : '') + '" data-s="' + esc(s) + '" aria-pressed="' + (s === status) + '">' +
            '<i class="dot" style="--c:' + statusColor(s) + '"></i>' + esc(s) + '</button>';
  });
  $('statusSeg').innerHTML = html;
}

$('statusSeg').onclick = function (e) {
  var b = e.target.closest('button');
  if (!b) return;
  status = b.dataset.s;
  Array.prototype.forEach.call($('statusSeg').children, function (x) {
    var on = x.dataset.s === status;
    x.setAttribute('aria-pressed', on);
    x.className = 'chip' + (on ? ' on' : '');
  });
};

// When the kind of problem changes: show the second dropdown only if that kind has parts / software.
$('kind').addEventListener('change', function () {
  var c = findCat(this.value);
  if (c && c.details.length) {
    $('partLabel').textContent = c.name === 'Software' ? 'Which software?' : 'Which part?';
    $('part').innerHTML = options(c.details, c.name === 'Software' ? 'Choose the software' : 'Choose the part');
    $('partWrap').hidden = false;
  } else {
    $('partWrap').hidden = true;
    $('part').innerHTML = '';
  }
});

// The two History filter dropdowns
function buildFilters() {
  $('fCat').innerHTML = options(S.cats.map(function (c) { return c.name; }), 'All kinds');
  $('fStatus').innerHTML = options(S.statuses, 'All statuses');
}

// Name suggestions for the "Who asked?" box (only active people)
function fillLists() {
  $('staffList').innerHTML = S.staff.filter(function (s) { return s.active !== 'No'; })
    .map(function (s) { return '<option value="' + esc(s.name) + '">'; }).join('');
}


/* =====================================================================
   6. TABS
   ===================================================================== */

// Shows one screen ('log', 'today', 'open', 'history', 'summary', 'account' or 'people').
// Only the five bottom tabs light up; Account and People are reached with the round button.
function showTab(name) {
  Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
    t.setAttribute('aria-selected', t.dataset.tab === name);
  });
  Array.prototype.forEach.call(document.querySelectorAll('.view'), function (v) {
    v.classList.toggle('on', v.id === 'v-' + name);
  });
  if (name === 'summary') renderSummary();
  if (name === 'people') loadPeople();
  window.scrollTo(0, 0);
}

document.querySelector('.tabs').onclick = function (e) {
  var t = e.target.closest('.tab');
  if (t) showTab(t.dataset.tab);
};
$('avatar').onclick = function () { showTab('account'); };
$('go-people').onclick = function () { showTab('people'); };
$('pplBack').onclick = function () { showTab('account'); };


/* =====================================================================
   7. LOG A JOB (the form)
   ===================================================================== */

// While typing a name: fill in the department and show their job history.
$('requester').addEventListener('input', function () {
  hideSimilar();
  var typed = this.value.trim();
  var match = staffMap[typed.toLowerCase()];

  // Fill in the department if we know it and the box is still empty
  if (match && match.dept && !$('dept').value && S.departments.indexOf(match.dept) > -1) $('dept').value = match.dept;

  if (!typed) { $('hint').textContent = ''; return; }

  // This person's earlier jobs (S.jobs is newest first; deleted ones are ignored)
  var mine = S.jobs.filter(function (j) {
    return !j.deleted && j.requester.toLowerCase() === typed.toLowerCase();
  });

  if (!mine.length) {
    $('hint').textContent = match ? 'No jobs logged for them yet.' : 'New name, they will be added to the staff list.';
    return;
  }
  $('hint').textContent = mine.length + ' earlier job' + (mine.length > 1 ? 's' : '') +
    '. Last: ' + catLabel(mine[0]) + ' on ' + jDate(mine[0]) + '.';
});

// --- "Did you mean...?" panel (shown when a new name looks like an existing one) ---
function hideSimilar() {
  $('similar').hidden = true;
  $('similar').innerHTML = '';
}

function showSimilar(names) {
  var typed = $('requester').value.trim();
  var html = '<p>This name looks like someone already on the list. Did you mean:</p><div class="chips">';
  names.forEach(function (n) {
    html += '<button type="button" class="chip" data-use="' + esc(n) + '">' + esc(n) + '</button>';
  });
  html += '<button type="button" class="chip" data-new="1">No, add "' + esc(typed) + '" as new</button></div>';
  $('similar').innerHTML = html;
  $('similar').hidden = false;
}

$('similar').onclick = function (e) {
  var b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.use) { $('requester').value = b.dataset.use; hideSimilar(); submitJob(false); }
  if (b.dataset.new) { hideSimilar(); submitJob(true); }
};

// "Save job" button
$('save').onclick = function () { submitJob(false); };

// Sends the form to createJob() in Code.gs. confirmNew = true means "yes, this is a new person".
function submitJob(confirmNew) {
  var requester = $('requester').value.trim();
  var issue = $('issue').value.trim();
  var c = findCat($('kind').value);

  // Everything marked required is checked here first, then again by the server
  if (!requester) { toast('Add who asked for the job.', true); $('requester').focus(); return; }
  if (!$('dept').value) { toast('Choose a department.', true); $('dept').focus(); return; }
  if (!c) { toast('Choose the kind of problem.', true); $('kind').focus(); return; }
  if (c.details.length && !$('part').value) { toast($('partLabel').textContent.replace('?', '') + ' needs an answer.', true); $('part').focus(); return; }
  if (!issue) { toast('Describe the issue.', true); $('issue').focus(); return; }

  var btn = $('save');
  btn.disabled = true;
  btn.textContent = 'Saving...';

  var job = {
    requester: requester,
    department: $('dept').value,
    category: c.name,
    detail: c.details.length ? $('part').value : '',
    issue: issue,
    action: $('action').value,
    status: status,
    confirmNew: !!confirmNew
  };

  authCall('createJob', [job], function (r) {
    btn.disabled = false;
    btn.textContent = 'Save job';

    if (r.needsConfirm) { showSimilar(r.similar); return; }   // ask "did you mean...?"

    applyResult(r);

    // Clear the form for the next job (status stays as it was)
    ['requester', 'issue', 'action'].forEach(function (id) { $(id).value = ''; });
    $('dept').value = '';
    $('kind').value = '';
    $('partWrap').hidden = true;
    $('hint').textContent = '';
    toast('Job saved (' + r.job.id + ').');
    $('requester').focus();
  }, function (e) {
    btn.disabled = false;
    btn.textContent = 'Save job';
    fail(e);
  });
}

// Adds a result from the server into the page's copy of the data and redraws everything.
// r can contain: job, staff
function applyResult(r) {
  var found = false;
  for (var i = 0; i < S.jobs.length; i++) {
    if (S.jobs[i].id === r.job.id) { S.jobs[i] = r.job; found = true; break; }
  }
  if (!found) S.jobs.unshift(r.job);
  upsert(S.staff, r.staff);
  buildMaps();
  fillLists();
  refreshLists();
  renderSummary();
}

// Adds or replaces a staff record in a list (matched by name, ignoring capitals)
function upsert(list, obj) {
  if (!obj) return;
  var key = obj.name.toLowerCase();
  for (var i = 0; i < list.length; i++) {
    if (list[i].name.toLowerCase() === key) { list[i] = obj; return; }
  }
  list.push(obj);
}


/* =====================================================================
   8. JOB CARDS
   ===================================================================== */

// Number of days between two dates written as 'yyyy-mm-dd'
function daysBetween(a, b) {
  var x = a.split('-'), y = b.split('-');
  return Math.round((Date.UTC(+y[0], +y[1] - 1, +y[2]) - Date.UTC(+x[0], +x[1] - 1, +x[2])) / 86400000);
}

// Builds the HTML for ONE job card. showAge = true adds "Open for 3 days".
// To change what a card shows, edit this function (and the .job styles in style.css).
function card(j, showAge) {
  var color = j.deleted ? 'var(--muted)' : statusColor(j.status);
  var age = '';
  if (showAge && !j.deleted && j.status !== RESOLVED) {
    var d = daysBetween(jDate(j), S.today);
    age = '<span>' + (d <= 0 ? 'Opened today' : 'Open for ' + d + ' day' + (d > 1 ? 's' : '')) + '</span>';
  }

  var buttons = j.deleted
    ? '<button class="link" data-act="restore">Restore</button>'
    : '<button class="link" data-act="edit">Update</button>';

  return '<article class="job' + (j.deleted ? ' gone' : '') + '" data-id="' + esc(j.id) + '" style="--led:' + color + '">' +

    // Top line: name, department, date and time
    '<div class="job-top"><strong>' + esc(j.requester) + '</strong>' +
      (j.dept ? '<span class="dept">' + esc(j.dept) + '</span>' : '') +
      '<span class="when">' + esc(jDate(j)) + ' ' + esc(jTime(j)) + '</span></div>' +

    // The issue and what was done
    '<p class="issue">' + esc(j.issue) + '</p>' +
    (j.action ? '<p class="action">Done: ' + esc(j.action) + '</p>' : '') +

    // Small details line + the Update button
    '<div class="meta">' +
      '<span class="pill"><i class="dot" style="--c:' + color + '"></i>' + (j.deleted ? 'Deleted' : esc(j.status)) + '</span>' +
      '<span>' + esc(catLabel(j)) + '</span>' +
      (j.by ? '<span>By ' + esc(j.by) + '</span>' : '') +
      age + buttons +
    '</div>' +

    // Hidden edit panel (opens when "Update" is pressed)
    '<div class="edit" hidden>' +
      '<label>Status</label><select data-f="status">' +
        S.statuses.map(function (s) { return '<option' + (s === j.status ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') +
      '</select>' +
      '<label>What was done</label><textarea data-f="action">' + esc(j.action) + '</textarea>' +
      '<div class="actions">' +
        '<button class="btn" data-act="save">Save changes</button>' +
        '<button class="btn ghost" data-act="cancel">Cancel</button>' +
        '<button class="btn ghost danger" data-act="delete">Delete job</button>' +
      '</div>' +
    '</div>' +
  '</article>';
}

// One click handler for every card button (Update / Save changes / Cancel / Delete / Restore).
// Fields in the edit panel are marked data-f="status" etc. and sent to updateJob().
document.querySelector('main').addEventListener('click', function (e) {
  var b = e.target.closest('[data-act]');
  if (!b) return;

  var article = b.closest('.job');
  var panel = article.querySelector('.edit');
  var id = article.dataset.id;

  if (b.dataset.act === 'edit') { panel.hidden = !panel.hidden; return; }   // open / close panel
  if (b.dataset.act === 'cancel') { panel.hidden = true; return; }

  if (b.dataset.act === 'save') {
    var patch = {};
    Array.prototype.forEach.call(panel.querySelectorAll('[data-f]'), function (el) {
      patch[el.dataset.f] = el.value;
    });
    b.disabled = true;
    b.textContent = 'Saving...';
    authCall('updateJob', [id, patch], function (r) {
      applyResult(r);
      toast('Changes saved.');
    }, function (err) {
      b.disabled = false;
      b.textContent = 'Save changes';
      fail(err);
    });
    return;
  }

  // Delete needs two taps, so a job is never deleted by accident
  if (b.dataset.act === 'delete') {
    if (!armed(b, 'Delete job')) return;
    authCall('deleteJob', [id], function (r) {
      applyResult(r);
      toast('Job deleted. Tick "Show deleted jobs" in History to restore it.');
    });
    return;
  }

  if (b.dataset.act === 'restore') {
    authCall('restoreJob', [id], function (r) {
      applyResult(r);
      toast('Job restored.');
    });
  }
});

// Two-tap safety for destructive buttons. The first tap changes the button to
// "Tap again to confirm" for 4 seconds; the second tap returns true.
function armed(button, normalText) {
  if (button.dataset.armed) { button.dataset.armed = ''; return true; }
  button.dataset.armed = '1';
  button.textContent = 'Tap again to confirm';
  setTimeout(function () { button.dataset.armed = ''; button.textContent = normalText; }, 4000);
  return false;
}


/* =====================================================================
   9. LISTS: TODAY, OPEN, HISTORY
   ===================================================================== */

// Puts job cards into a list area, or a friendly message if there are none.
function list(el, jobs, emptyMessage, showAge) {
  el.innerHTML = jobs.length
    ? jobs.map(function (j) { return card(j, showAge); }).join('')
    : '<div class="empty">' + emptyMessage + '</div>';
}

// Redraws Today, Open and History (call this whenever the data changes).
function refreshLists() {
  var live = S.jobs.filter(function (j) { return !j.deleted; });
  var today = live.filter(function (j) { return jDate(j) === S.today; });
  var open = live.filter(function (j) { return j.status !== RESOLVED; }).reverse();   // oldest first

  // Badges on the tabs
  $('n-today').textContent = today.length;
  $('n-open').textContent = open.length;

  var resolved = today.filter(function (j) { return j.status === RESOLVED; }).length;
  $('todaySub').textContent = today.length ? today.length + ' logged, ' + resolved + ' resolved' : '';

  list($('todayList'), today, 'Nothing logged yet today. Use Log when the first request comes in.', true);
  list($('openList'), open, 'No open jobs. Everything logged so far is resolved.', true);
  renderHistory();
}

// The jobs the History tab is showing: search box, the two filters and "Show deleted".
function historyResults() {
  var q = $('q').value.trim().toLowerCase();
  var category = $('fCat').value;
  var statusFilter = $('fStatus').value;
  var showDeleted = $('showDeleted').checked;

  return S.jobs.filter(function (j) {
    if (j.deleted && !showDeleted) return false;
    if (category && j.category !== category) return false;
    if (statusFilter && j.status !== statusFilter) return false;
    // The search looks through all of these fields at once
    if (q && (j.requester + ' ' + j.dept + ' ' + catLabel(j) + ' ' + j.issue + ' ' + j.action + ' ' + j.by + ' ' + j.id)
        .toLowerCase().indexOf(q) === -1) return false;
    return true;
  });
}

function renderHistory() {
  var results = historyResults();

  list($('histList'), results.slice(0, histLimit), 'No jobs match. Try a different search or filter.', false);

  // "Show more" button appears only when there are more results than shown
  $('more').hidden = results.length <= histLimit;
  $('more').textContent = 'Show more (' + (results.length - histLimit) + ' left)';
}

// Re-run the history list whenever a filter changes
['q', 'fCat', 'fStatus', 'showDeleted'].forEach(function (id) {
  $(id).addEventListener('input', function () {
    histLimit = PAGE_SIZE;
    renderHistory();
  });
});

$('more').onclick = function () {
  histLimit += PAGE_SIZE;
  renderHistory();
};


/* =====================================================================
   10. SUMMARY TAB
   ===================================================================== */

function pad(n) { return (n < 10 ? '0' : '') + n; }

// Date -> 'yyyy-mm-dd'
function fmt(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

// First day of the chosen period, as 'yyyy-mm-dd'
function rangeStart(kind) {
  var p = S.today.split('-');
  var d = new Date(+p[0], +p[1] - 1, +p[2]);
  if (kind === 'week') { d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return fmt(d); }  // weeks start on Monday
  if (kind === 'month') return S.today.slice(0, 8) + '01';
  if (kind === '30') { d.setDate(d.getDate() - 29); return fmt(d); }
  return '0000-00-00';   // all time
}

// Jobs inside the period chosen on the Summary tab (deleted jobs are left out).
function periodJobs() {
  var from = rangeStart($('range').value);
  return S.jobs.filter(function (j) { return !j.deleted && jDate(j) >= from && jDate(j) <= S.today; });
}

// Counts jobs per value of a field, e.g. tally(jobs, 'category') -> [['Printer', 12], ['Mouse', 5]]
// Jobs with nothing in that field are skipped.
function tally(jobs, key) {
  var counts = {};
  jobs.forEach(function (j) {
    var k = j[key];
    if (!k) return;
    counts[k] = (counts[k] || 0) + 1;
  });
  return Object.keys(counts)
    .map(function (k) { return [k, counts[k]]; })
    .sort(function (a, b) { return b[1] - a[1]; });   // biggest first
}

// Builds one bar chart block. 'max' = how many rows to show.
function bars(title, rows, max) {
  if (!rows.length) return '';
  var top = rows[0][1];
  return '<div class="cd"><h3>' + title + '</h3>' + rows.slice(0, max).map(function (r) {
    return '<div class="bar"><span>' + esc(r[0]) + '</span>' +
           '<span class="t"><i style="width:' + Math.round(r[1] / top * 100) + '%"></i></span>' +
           '<span class="v">' + r[1] + '</span></div>';
  }).join('') + '</div>';
}

// Draws the Summary tab for the chosen period (deleted jobs are left out).
function renderSummary() {
  if (!S.today) return;   // data not loaded yet

  var kind = $('range').value;
  var from = rangeStart(kind);
  var jobs = periodJobs();

  $('rangeLabel').textContent = kind === 'all' ? 'All jobs on record' : 'From ' + from + ' to ' + S.today;

  if (!jobs.length) {
    $('sumBody').innerHTML = '<div class="empty">No jobs in this period.</div>';
    return;
  }

  var resolved = jobs.filter(function (j) { return j.status === RESOLVED; }).length;

  // Number of different days that had jobs (for "jobs per working day")
  var days = {};
  jobs.forEach(function (j) { days[jDate(j)] = 1; });

  $('sumBody').innerHTML =
    '<div class="stats">' +
      '<div class="stat"><b>' + jobs.length + '</b><span>Jobs logged</span></div>' +
      '<div class="stat"><b>' + resolved + '</b><span>Resolved</span></div>' +
      '<div class="stat"><b>' + (jobs.length - resolved) + '</b><span>Still open</span></div>' +
      '<div class="stat"><b>' + (jobs.length / Object.keys(days).length).toFixed(1) + '</b><span>Jobs per working day</span></div>' +
    '</div>' +
    bars('By kind of problem', tally(jobs, 'category'), 12) +
    bars('By part or software', tally(jobs, 'detail'), 10) +
    bars('By department', tally(jobs, 'dept'), 14) +
    bars('Most frequent requesters', tally(jobs, 'requester'), 8);
}

$('range').onchange = renderSummary;
$('print').onclick = function () { window.print(); };


/* =====================================================================
   11. EXPORT TO A SPREADSHEET FILE (CSV)
   A CSV file opens in Excel, Google Sheets, Numbers and LibreOffice.
   History tab: exports exactly what the search and filters currently show.
   Summary tab: exports every job in the chosen period.
   To add or remove a column, change EXPORT_COLUMNS below.
   ===================================================================== */

// Column title -> how to get the value from a job.
var EXPORT_COLUMNS = [
  ['Job ID',            function (j) { return j.id; }],
  ['Date',              function (j) { return jDate(j); }],
  ['Time',              function (j) { return jTime(j); }],
  ['Requester',         function (j) { return j.requester; }],
  ['Department',        function (j) { return j.dept; }],
  ['Kind of problem',   function (j) { return j.category; }],
  ['Part or software',  function (j) { return j.detail; }],
  ['Issue',             function (j) { return j.issue; }],
  ['Action taken',      function (j) { return j.action; }],
  ['Status',            function (j) { return j.deleted ? 'Deleted' : j.status; }],
  ['Resolved at',       function (j) { return j.resolved; }],
  ['Logged by',         function (j) { return j.by; }],
  ['Last updated',      function (j) { return j.updated; }]
];

// One value -> safe CSV cell. Text is wrapped in quotes (quotes inside are doubled).
// Text starting with = + - @ gets a leading ' so Excel never runs it as a formula.
function csvCell(v) {
  var t = String(v == null ? '' : v);
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
  return '"' + t.replace(/"/g, '""') + '"';
}

// List of jobs -> CSV text (header row first, one row per job).
function jobsToCsv(jobs) {
  var rows = [EXPORT_COLUMNS.map(function (c) { return csvCell(c[0]); }).join(',')];
  jobs.forEach(function (job) {
    rows.push(EXPORT_COLUMNS.map(function (c) { return csvCell(c[1](job)); }).join(','));
  });
  return rows.join('\r\n');
}

// Saves text as a file on this device.
// The leading \ufeff makes Excel read accents and symbols correctly.
function downloadFile(filename, text) {
  var blob = new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
}

// Exports a list of jobs. 'label' goes in the file name, e.g. it-jobs-history-2026-10-09.csv
function exportJobs(jobs, label) {
  if (!jobs.length) { toast('Nothing to export.', true); return; }
  downloadFile('it-jobs-' + label + '-' + S.today + '.csv', jobsToCsv(jobs));
  toast('Exported ' + jobs.length + ' job' + (jobs.length > 1 ? 's' : '') + '.');
}

$('exportHist').onclick = function () { exportJobs(historyResults(), 'history'); };
$('exportSum').onclick = function () { exportJobs(periodJobs(), $('range').value); };


/* =====================================================================
   12. PEOPLE WITH ACCESS
   Everyone on the list is an admin: they can add, block, remove or reset anyone else.
   ===================================================================== */

// How each status looks: [label, colour]
var PERSON_STATUS = {
  active:    ['Active', 'var(--done)'],
  temporary: ['Temporary password', 'var(--open)'],
  expired:   ['Temporary password expired', 'var(--open)'],
  unclaimed: ['Not signed up yet', 'var(--open)'],
  blocked:   ['Blocked', 'var(--muted)']
};

// Asks the server for the list and draws it.
function loadPeople() {
  $('pplMsg').textContent = '';
  authCall('listPeople', [], function (r) { PEOPLE = r; renderPeople(); });
}

// The small grey line under a person's status
function personDetail(p) {
  if (p.status === 'active') return p.lastLogin ? 'Last sign-in ' + p.lastLogin : 'Has not signed in yet';
  if (p.status === 'temporary') return (p.lastLogin ? 'Must choose a new password' : 'Not signed in yet') + '. Expires ' + p.expires;
  if (p.status === 'expired') return 'Expired ' + p.expires + '. Reset to give a new one';
  if (p.status === 'unclaimed') return 'Has not signed up yet';
  return 'Cannot sign in';
}

// The buttons that make sense for a person in each state
function personButtons(p) {
  if (p.you) return '';
  var g = function (act, text) { return '<button class="btn ghost" data-pact="' + act + '" data-text="' + text + '">' + text + '</button>'; };
  if (p.status === 'blocked') return g('unblock', 'Unblock') + g('remove', 'Remove');
  if (p.status === 'unclaimed') return '';
  var neverSignedIn = !p.lastLogin;
  return (neverSignedIn ? g('remove', 'Remove') : g('block', 'Block')) + g('reset', 'Reset to temporary password');
}

function renderPeople() {
  var n = PEOPLE.people.length, full = n >= PEOPLE.max;
  $('pplCount').textContent = n + ' of ' + PEOPLE.max + ' people';
  $('pplAdd').disabled = full;
  $('pplHint').textContent = full
    ? 'The list is full. Remove someone to make room for a new person.'
    : 'They sign in with the shared temporary password and must choose their own straight away. ' +
      (PEOPLE.max - n) + ' place' + (PEOPLE.max - n > 1 ? 's' : '') + ' left.';

  $('pplList').innerHTML = PEOPLE.people.map(function (p) {
    var st = PERSON_STATUS[p.status] || PERSON_STATUS.active;
    var btns = personButtons(p);
    return '<article class="job" data-person="' + esc(p.name) + '" style="--led:' + st[1] + '">' +
      '<div class="job-top"><strong>' + esc(p.name) + '</strong>' + (p.you ? '<span class="dept">You</span>' : '') + '</div>' +
      '<div class="meta"><span class="pill"><i class="dot" style="--c:' + st[1] + '"></i>' + st[0] + '</span><span>' + esc(personDetail(p)) + '</span></div>' +
      (btns ? '<div class="pbtns">' + btns + '</div>' : '') +
    '</article>';
  }).join('');
}

// Add a person
function addPerson() {
  var name = $('pplName').value.trim();
  $('pplMsg').textContent = '';
  if (!name) { $('pplMsg').textContent = 'Type the person\'s name.'; return; }
  var btn = $('pplAdd');
  btn.disabled = true;
  authCall('addPerson', [name], function (r) {
    PEOPLE = r;
    $('pplName').value = '';
    renderPeople();
    toast(name + ' added. Tell them to sign in with the temporary password.');
  }, function (e) {
    $('pplMsg').textContent = errText(e);
    renderPeople();   // puts the button back to the right state
  });
}
$('pplAdd').onclick = addPerson;
$('pplName').addEventListener('keydown', function (e) { if (e.key === 'Enter') addPerson(); });

// Block / unblock / reset / remove. Block, reset and remove need a second tap.
$('pplList').onclick = function (e) {
  var b = e.target.closest('[data-pact]');
  if (!b) return;
  var act = b.dataset.pact;
  var name = b.closest('.job').dataset.person;
  if (act !== 'unblock' && !armed(b, b.dataset.text)) return;

  var fn = { block: 'blockPerson', unblock: 'unblockPerson', reset: 'resetPerson', remove: 'removePerson' }[act];
  var done = {
    block: name + ' is blocked.', unblock: name + ' can sign in again.',
    reset: name + ' now has the temporary password and must choose a new one.', remove: name + ' removed.'
  }[act];
  authCall(fn, [name], function (r) { PEOPLE = r; renderPeople(); toast(done); }, function (err) { fail(err); });
};
