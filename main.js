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
            callback: (resp) => {
                console.log('Received auth callback:', resp);
                if (resp.error !== undefined) {
                    console.error('Auth error:', resp);
                    throw (resp);
                }
                accessToken = resp.access_token;
                onAuthenticated();
            },
        });
        console.log('GIS TokenClient initialized.');
    } catch (e) {
        console.error('Error initializing GIS:', e);
        document.getElementById('auth-status').textContent = 'OAuth Config Error';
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
    document.getElementById('auth-btn').textContent = 'Signed In';
    document.getElementById('auth-btn').disabled = true;
    document.getElementById('auth-status').textContent = 'Syncing...';
    
    try {
        gapi.client.setToken({ access_token: accessToken });

        // Load Sheet API
        await gapi.client.load('sheets', 'v4');
        
        // Find or Create Sheet
        await findOrCreateSpreadsheet();
        
        document.getElementById('auth-status').textContent = 'Connected to Sheets';
        loadEntries(); // Refresh from cloud
    } catch (err) {
        console.error('Error in onAuthenticated:', err);
        document.getElementById('auth-status').textContent = 'Sync Error';
    }
}

async function findOrCreateSpreadsheet() {
    const storedId = localStorage.getItem('dailyWinsSheetId');
    if (storedId) {
        spreadsheetId = storedId;
        return;
    }

    // Search for existing file named "Daily Wins Widget Data"
    const response = await fetch('https://www.googleapis.com/drive/v3/files?q=name="Daily Wins Widget Data" and trashed=false', {
        headers: { 'Authorization': `Bearer ${accessToken}` }
    });
    const data = await response.json();
    
    if (data.files && data.files.length > 0) {
        spreadsheetId = data.files[0].id;
    } else {
        // Create new
        const createResp = await gapi.client.sheets.spreadsheets.create({
            properties: { title: 'Daily Wins Widget Data' }
        });
        spreadsheetId = createResp.result.spreadsheetId;
        
        // Setup headers
        await gapi.client.sheets.spreadsheets.values.update({
            spreadsheetId: spreadsheetId,
            range: 'Sheet1!A1:E1',
            valueInputOption: 'RAW',
            resource: {
                values: [['Date', 'Wins', 'Goals', 'Timestamp', 'JSON']]
            }
        });
    }
    localStorage.setItem('dailyWinsSheetId', spreadsheetId);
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
            await gapi.client.sheets.spreadsheets.values.append({
                spreadsheetId: spreadsheetId,
                range: 'Sheet1!A2',
                valueInputOption: 'RAW',
                resource: {
                    values: [[
                        entry.date,
                        wins.join(', '),
                        goals.map(g => `${g.text} (${g.priority})`).join(', '),
                        entry.timestamp,
                        JSON.stringify(entry)
                    ]]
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
            const response = await gapi.client.sheets.spreadsheets.values.get({
                spreadsheetId: spreadsheetId,
                range: 'Sheet1!E2:E',
            });
            const values = response.result.values;
            if (values && values.length > 0) {
                // Map back to entry objects
                const remoteEntries = values.map(row => JSON.parse(row[0])).reverse();
                // Naive sync: just use remote if different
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

