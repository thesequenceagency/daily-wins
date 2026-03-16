// Google Sheets Configuration
const CLIENT_ID = '803858154240-0j7urr0cot1gecoqpdcd6vhr1iq8h8nf.apps.googleusercontent.com';
const SCOPES = 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.file';

let tokenClient;
let accessToken = null;
let spreadsheetId = null;

document.addEventListener('DOMContentLoaded', () => {
    // Set current date
    const dateElement = document.getElementById('current-date');
    const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
    dateElement.textContent = new Date().toLocaleDateString('en-US', options);

    // Initial UI state
    loadEntries();

    // Event listeners
    document.getElementById('save-btn').addEventListener('click', handleSave);
    document.getElementById('auth-btn').addEventListener('click', handleAuthClick);

    // Wait for Google Scripts to load
    document.getElementById('auth-status').textContent = 'Loading Google API...';
    let attempts = 0;
    const checkGapi = setInterval(() => {
        attempts++;
        const gapiLoaded = typeof gapi !== 'undefined';
        const googleLoaded = typeof google !== 'undefined';
        
        console.log(`Checking Google APIs (Attempt ${attempts}): gapi=${gapiLoaded}, google=${googleLoaded}`);

        if (gapiLoaded && googleLoaded) {
            clearInterval(checkGapi);
            console.log('Google APIs detected. Initializing GIS...');
            initializeGis();
            gapi.load('client', async () => {
                console.log('GAPI client library loaded.');
                await gapi.client.init({});
                console.log('GAPI client initialized.');
                document.getElementById('auth-status').textContent = 'Ready to Sign In';
            });
        }
        
        if (attempts > 100) { // 10 seconds
            clearInterval(checkGapi);
            document.getElementById('auth-status').textContent = 'API Load Timeout';
            console.error('Google APIs failed to load within 10 seconds. Check your internet or script tags.');
        }
    }, 100);
});

function initializeGis() {
    try {
        tokenClient = google.accounts.oauth2.initTokenClient({
            client_id: CLIENT_ID,
            scope: SCOPES,
            callback: async (resp) => {
                console.log('Received auth callback:', resp);
                if (resp.error !== undefined) {
                    console.error('Auth error:', resp);
                    document.getElementById('auth-status').textContent = 'Auth Error: ' + resp.error;
                    return;
                }
                accessToken = resp.access_token;
                await onAuthenticated();
            },
        });
        console.log('GIS TokenClient initialized.');
    } catch (e) {
        console.error('Error initializing GIS:', e);
        document.getElementById('auth-status').textContent = 'GIS Init Error';
    }
}

function handleAuthClick() {
    console.log('Sign-in button clicked.');
    if (!tokenClient) {
        console.error('TokenClient not initialized yet!');
        alert('Google API is still loading. Please wait a few seconds.');
        return;
    }
    tokenClient.requestAccessToken({ prompt: 'consent' });
}

async function onAuthenticated() {
    const authBtn = document.getElementById('auth-btn');
    const authStatus = document.getElementById('auth-status');
    
    authBtn.textContent = 'Signed In';
    authBtn.classList.add('signed-in');
    authBtn.disabled = true;
    authStatus.textContent = 'Syncing...';
    
    try {
        // Initialize gapi.client with discovery docs
        await gapi.client.init({
            apiKey: '', // Not strictly needed for user data with OAuth2, but good practice if using public data
            discoveryDocs: [
                'https://sheets.googleapis.com/$discovery/rest?version=v4',
                'https://www.googleapis.com/discovery/v1/apis/drive/v3/rest'
            ],
        });
        
        gapi.client.setToken({ access_token: accessToken });
        
        // Find or Create Sheet
        await findOrCreateSpreadsheet();
        
        authStatus.textContent = 'Connected to Sheets';
        await loadEntries(); // Refresh from cloud
    } catch (err) {
        console.error('Error in onAuthenticated:', err);
        authStatus.textContent = 'Auth/Sync Error';
        authBtn.disabled = false;
        authBtn.textContent = 'Retry Sync';
    }
}

async function findOrCreateSpreadsheet() {
    const storedId = localStorage.getItem('dailyWinsSheetId');
    if (storedId) {
        spreadsheetId = storedId;
        console.log('Using stored spreadsheet ID:', spreadsheetId);
        return;
    }

    try {
        // Search for existing file named "Daily Wins Widget Data"
        console.log('Searching for existing spreadsheet...');
        const response = await gapi.client.drive.files.list({
            q: "name = 'Daily Wins Widget Data' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false",
            fields: 'files(id, name)',
            spaces: 'drive'
        });
        
        const files = response.result.files;
        if (files && files.length > 0) {
            spreadsheetId = files[0].id;
            console.log('Found existing spreadsheet:', spreadsheetId);
            
            // Verify/Update headers to ensure agents can read the structure
            console.log('Verifying spreadsheet headers...');
            await gapi.client.sheets.spreadsheets.values.update({
                spreadsheetId: spreadsheetId,
                range: 'Sheet1!A1:L1',
                valueInputOption: 'RAW',
                resource: {
                    values: [[
                        'Date', 'Timestamp', 
                        'Win 1', 'Win 2', 'Win 3', 
                        'Goal 1', 'Priority 1', 
                        'Goal 2', 'Priority 2', 
                        'Goal 3', 'Priority 3', 
                        'Full JSON'
                    ]]
                }
            });
        } else {
            // Create new
            console.log('Creating new spreadsheet...');
            const createResp = await gapi.client.sheets.spreadsheets.create({
                resource: {
                    properties: { title: 'Daily Wins Widget Data' }
                }
            });
            spreadsheetId = createResp.result.spreadsheetId;
            console.log('Created new spreadsheet:', spreadsheetId);
            
            // Setup headers for a structured, agent-friendly layout
            await gapi.client.sheets.spreadsheets.values.update({
                spreadsheetId: spreadsheetId,
                range: 'Sheet1!A1:L1',
                valueInputOption: 'RAW',
                resource: {
                    values: [[
                        'Date', 'Timestamp', 
                        'Win 1', 'Win 2', 'Win 3', 
                        'Goal 1', 'Priority 1', 
                        'Goal 2', 'Priority 2', 
                        'Goal 3', 'Priority 3', 
                        'Full JSON'
                    ]]
                }
            });
        }
        localStorage.setItem('dailyWinsSheetId', spreadsheetId);
    } catch (err) {
        console.error('Error in findOrCreateSpreadsheet:', err);
        throw err;
    }
}

async function handleSave() {
    // Gather Wins
    const wins = [
        document.getElementById('win-1').value.trim(),
        document.getElementById('win-2').value.trim(),
        document.getElementById('win-3').value.trim()
    ].filter(Boolean);

    // Gather Goals
    const goals = [
        {
            text: document.getElementById('goal-1').value.trim(),
            priority: document.getElementById('goal-1-priority').value
        },
        {
            text: document.getElementById('goal-2').value.trim(),
            priority: document.getElementById('goal-2-priority').value
        },
        {
            text: document.getElementById('goal-3').value.trim(),
            priority: document.getElementById('goal-3-priority').value
        }
    ].filter(g => g.text);

    if (wins.length === 0 && goals.length === 0) {
        alert("Please enter at least one win or goal to save.");
        return;
    }

    const entry = {
        id: Date.now().toString(),
        date: new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }),
        timestamp: new Date().getTime(),
        wins: wins,
        goals: goals
    };

    // Save to LocalStorage (Always)
    saveToLocalStorage(entry);

    // Sync to Sheets (If authenticated)
    if (spreadsheetId) {
        try {
            // Flatten entry for the structured sheet (12 columns)
            const row = [
                entry.date,
                entry.timestamp,
                wins[0] || '',
                wins[1] || '',
                wins[2] || '',
                goals[0]?.text || '',
                goals[0]?.priority || '',
                goals[1]?.text || '',
                goals[1]?.priority || '',
                goals[2]?.text || '',
                goals[2]?.priority || '',
                JSON.stringify(entry)
            ];

            await gapi.client.sheets.spreadsheets.values.append({
                spreadsheetId: spreadsheetId,
                range: 'Sheet1!A2',
                valueInputOption: 'RAW',
                resource: {
                    values: [row]
                }
            });
        } catch (e) {
            console.error('Sheet Sync Failed', e);
        }
    }

    clearInputs();
    loadEntries();

    // Visual feedback
    const btn = document.getElementById('save-btn');
    const originalText = btn.innerHTML;
    btn.innerHTML = '<span>Saved!</span> <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';
    btn.style.background = 'linear-gradient(135deg, #10b981, #059669)';
    
    setTimeout(() => {
        btn.innerHTML = originalText;
        btn.style.background = '';
    }, 2000);
}

function saveToLocalStorage(entry) {
    let entries = getEntriesFromStorage();
    entries.unshift(entry);
    localStorage.setItem('dailyWinsEntries', JSON.stringify(entries));
}

function getEntriesFromStorage() {
    const raw = localStorage.getItem('dailyWinsEntries');
    if (!raw) return [];
    try {
        return JSON.parse(raw);
    } catch (e) {
        return [];
    }
}

async function loadEntries() {
    const timeline = document.getElementById('timeline');
    let entries = getEntriesFromStorage();

    // If we have a sheet ID, let's try to pull the latest from the cloud to sync
    if (spreadsheetId) {
        try {
            // Pull from the last column (L) which contains the JSON
            const response = await gapi.client.sheets.spreadsheets.values.get({
                spreadsheetId: spreadsheetId,
                range: 'Sheet1!L2:L',
            });
            const values = response.result.values;
            if (values && values.length > 0) {
                // Map back to entry objects, filtering out any empty JSON rows
                const remoteEntries = values
                    .map(row => row[0] ? JSON.parse(row[0]) : null)
                    .filter(e => e !== null)
                    .reverse();
                
                // Naive sync: just use remote if different (could be improved with merge logic)
                entries = remoteEntries;
                localStorage.setItem('dailyWinsEntries', JSON.stringify(entries));
            }
        } catch (e) {
            console.error('Remote load failed, using local cache', e);
        }
    }

    timeline.innerHTML = '';
    if (entries.length === 0) {
        timeline.innerHTML = '<div class="empty-state">Your dashboard is empty. Start by logging your first wins above!</div>';
        return;
    }

    entries.forEach(entry => {
        const entryEl = document.createElement('div');
        entryEl.className = 'timeline-entry';

        const winsHtml = entry.wins.length > 0 
            ? `<div>
                <h4 style="margin-bottom:0.8rem; color: #cbd5e1;">Wins</h4>
                <ul class="summary-list">
                    ${entry.wins.map(w => `<li class="win-item">${escapeHtml(w)}</li>`).join('')}
                </ul>
               </div>`
            : '<div><span class="empty-state">No wins recorded.</span></div>';

        const goalsHtml = entry.goals.length > 0
            ? `<div>
                <h4 style="margin-bottom:0.8rem; color: #cbd5e1;">Next Goals</h4>
                <ul class="summary-list">
                    ${entry.goals.map(g => `
                        <li class="goal-item">
                            <span class="priority-badge p-${g.priority}">${g.priority[0]}</span>
                            <span>${escapeHtml(g.text)}</span>
                        </li>
                    `).join('')}
                </ul>
               </div>`
            : '<div><span class="empty-state">No goals set.</span></div>';

        entryEl.innerHTML = `
            <div class="timeline-entry-header">
                <span class="entry-date">${entry.date}</span>
                <button class="delete-btn" data-id="${entry.id}" style="background:none; border:none; color:var(--text-muted); cursor:pointer; font-size:1.2rem;">&times;</button>
            </div>
            <div class="entry-content">
                ${winsHtml}
                ${goalsHtml}
            </div>
        `;
        timeline.appendChild(entryEl);
    });

    document.querySelectorAll('.delete-btn').forEach(btn => {
        btn.onclick = (e) => {
            const id = e.target.getAttribute('data-id');
            deleteEntry(id);
        };
    });
}

function deleteEntry(id) {
    if(confirm('Are you sure you want to delete this entry? (Cloud deletion only via Google Sheets directly)')) {
        let entries = getEntriesFromStorage();
        entries = entries.filter(e => e.id !== id);
        localStorage.setItem('dailyWinsEntries', JSON.stringify(entries));
        loadEntries();
    }
}

function clearInputs() {
    const inputs = document.querySelectorAll('input[type="text"]');
    inputs.forEach(input => input.value = '');
    document.getElementById('goal-1-priority').value = 'Medium';
    document.getElementById('goal-2-priority').value = 'Medium';
    document.getElementById('goal-3-priority').value = 'Low';
}

function escapeHtml(unsafe) {
    return unsafe.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

// Service Worker Registration
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js')
            .then(reg => console.log('SW registered!', reg))
            .catch(err => console.log('SW registration failed: ', err));
    });
}

