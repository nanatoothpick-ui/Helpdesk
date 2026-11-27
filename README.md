# IT Job Log: setup

Two parts that talk to each other:

| Part | Where it lives | Files |
|---|---|---|
| **Backend** (the Google Sheet: data, sign-in, rules, history, backups) | Google Apps Script, inside a Google Sheet | `apps-script/Code.gs` |
| **Page** (what people see) | GitHub Pages, so it works from any device | `github-pages/index.html`, `style.css`, `script.js` |

## Part 1: backend (do this first)

1. Create a **new, empty** Google Sheet and name it **IT Job Log**. (If you tried an earlier version, do not reuse its Sheet. The tabs have changed.)
2. **Extensions > Apps Script**. Replace the contents of `Code.gs` with `apps-script/Code.gs`.
3. Select `setup` in the function dropdown and click **Run**. Approve the permissions (Sheets, and Drive for the weekly backup). If Google says "hasn't verified this app", click **Advanced > Go to (project)**.
4. **Deploy > New deployment > Web app**: Execute as **Me**, Who has access **Anyone**.
5. Open the web app address in your browser. You should see `{"ok":true,"data":{"service":"IT Job Log API","status":"running"}}`.
6. If the address is different from the one in `github-pages/script.js` (`API_URL`, near the top), replace it there.

**Check the Sheet:** you should now see the tabs Jobs, Staff, History, Categories, Config, Users, Access Log and Error Log.

## Part 2: the page (GitHub Pages)

1. Create a **public** GitHub repository and upload `index.html`, `style.css` and `script.js` to its root.
2. **Settings > Pages**: Deploy from a branch, **main**, folder **/ (root)**, Save.
3. After about a minute the page is live at `https://YOUR-USERNAME.github.io/REPOSITORY-NAME/`.

Nothing secret is in the repository. The backend address is not a password; the sign-in is what protects the data.

## Day one: getting people in

1. **Nana** opens the page, taps **First time setting this up? Sign up**, types `Nana` and chooses a password.
2. **El Jefe** does the same with `El Jefe`. After both, the sign-up link disappears for good.
3. Open the account menu (round button, top right) > **People with access** > type a name > **Add person**. Repeat for up to **6 people** in total.
4. Each added person signs in with their name and the **shared temporary password** (it is set by `TEMP_PASSWORD` at the top of `Code.gs`) and is made to choose their own password straight away.

Do the founder sign-ups first. Until both founders have signed up, anyone who finds the page and types a founder's name could take that account.

## Access rules

- Up to 6 people, all admins. Anyone on the list can add, block, unblock, remove or reset anyone else (not themselves).
- **Temporary password:** it only works until the person has chosen their own password, and expires after 3 days if unused (`TEMP_DAYS`). **Reset to temporary password** gives a fresh one (also when someone forgets their password). A reset takes effect immediately, even if the person is signed in.
- **Block** signs a person out on their next action. **Remove** frees a place; it is available for blocked people and for people who never signed in. Their old jobs keep their name.
- 5 wrong passwords lock a name for 15 minutes. Because the backend address is public, someone could trigger that lock on purpose. It stops them getting in, but could keep you out for 15 minutes. No data is exposed.
- Passwords are never stored, only a salted, scrambled version. The **Access Log** tab records who added, blocked, reset or removed whom.
- Sessions last 6 hours of activity.
- On a shared computer, change `localStorage` to `sessionStorage` in `script.js` (see the comment above the `store` function).

## Editing the lists (no code needed)

- **Categories tab:** column A is the kind of problem, column B the part or software under it. Add a row to add an option. A kind with parts listed (System Unit, Software) shows a second dropdown and needs an answer.
- **Config tab:** column A is the status list, column B the departments. Keep one status named `Resolved`.

## The form rules

- **Required:** who asked, department, kind of problem, the part or software (for kinds that have a list), and the issue.
- A person's department fills in automatically next time they are typed, and follows their latest job.
- A new name that looks like an existing one (for example "Kofi" and "Kofi Mensah") prompts "Did you mean...?" before it is added.
- Jobs are never really deleted. Delete hides a job; tick **Show deleted jobs** in History to restore it. Every change is recorded in the **History** tab.

## Exporting

- **History > Export to CSV** downloads exactly what the search and filters show. **Summary > Export to CSV** downloads every job in the chosen period. CSV files open in Excel and Google Sheets.
- You can also use **File > Download** in the Sheet at any time.
- **Backups:** every Sunday around 2am the Sheet is copied into a Drive folder called *IT Job Log Backups* (newest 8 kept). You can also run `weeklyBackup` by hand.

## Updating later

- **Page changes:** upload the changed file to GitHub. Do a hard refresh if you do not see it (Ctrl+Shift+R).
- **Backend changes:** paste the new `Code.gs`, then **Deploy > Manage deployments > pencil icon > Version: New version > Deploy**. Saving alone does not update the live backend. Editing the existing deployment keeps the same address.
- A new tab or column needs `setup` run again.

## If something goes wrong

- **"This page is not connected yet":** `API_URL` in `script.js` still has the placeholder.
- **"Could not reach the server":** check your internet, then open the backend address in a browser. If you see a Google sign-in page, the deployment access is not **Anyone**. If you see an error, the pasted `Code.gs` is not the latest, or no new version was created.
- **Page has no styling:** `style.css` is not in the same folder as `index.html`.
- **An error shown on screen** is also written to the **Error Log** tab. Send me the text.
