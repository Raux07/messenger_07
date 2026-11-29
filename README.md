# Rachel Motion Messenger

1. Open this folder in VS Code (File > Open Folder).
2. Open the terminal (Ctrl + `) and run:

       npm install
       npm run dev

3. Open http://localhost:3500 in your browser.

The sign in / create account screen opens first, then the messenger.

## How accounts work
- **Create account** saves the nickname and a *hashed* password (scrypt + salt) to `data/users.json`.
- **Sign in** only works for nicknames that were created. A wrong password is refused.
- After 5 wrong passwords for one nickname, sign in pauses for 60 seconds.
- The chat accepts only signed-in users, and the sender name comes from the sign in, so nobody can pose as someone else.
- `data/` holds the accounts, messages, calls, voice files, notification devices and the secret keys. Do not share or commit it. Delete `data/users.json` to reset all accounts.

## Private messages
- The left column lists your conversations (only people you have talked with), newest first, with the last message, the time and an unread badge.
- **New chat** opens a search by nickname. Pick a person to start a conversation; it appears in the list after the first message.
- Messages are delivered only to the two people in the conversation. The sender name comes from the sign in.
- History is saved to `data/messages.json`, so messages stay after a page reload or a server restart, and you can write to someone who is offline.
- A green dot shows who is online. The browser tab title shows the number of unread messages.
- On a phone the screen shows either the list or the conversation (back arrow returns to the list).

## Voice messages
- Press the microphone button next to the message field to record. A bar shows the time and a live waveform. Press **Send** to send, the bin to cancel (Esc also cancels).
- A voice message can be 1 to 120 seconds long. It appears in the chat with a play button, a waveform and the length. Only the two people in the conversation can listen to it.
- The browser asks for permission to use the microphone. Recording works on `http://localhost:3500` or on HTTPS pages.
- Audio files are saved in `data/voice/`. The Volume slider also sets how loud voice messages play.

## "typing…", Settings and Calls
- When the other person types, their name shows "typing…" in the chat header and in the chat list ("recording a voice message…" while they record).
- **Colors** (the button at the bottom left): 8 ready-made themes (Night Mint is the original) or your own colors for the background, the panels and the accent (buttons and your messages). Very light colors are darkened automatically so the text stays readable. The choice is remembered in the browser and does not change what other people see.
- **Settings** (the menu button, top left): text size (Small, Medium, Large), sound for new messages, and Sign out. Choices are remembered in the browser.
- **Calls** (the phone button in the left bar): history of calls (outgoing, incoming, missed, declined) with a button to call again.
- **Voice and video calls**: open a chat and press the phone or camera button at the top right. The other person sees an incoming call screen and can accept or decline. During a call: mute, camera on/off, end call. Calls ring for 30 seconds, then count as missed.
- Calls go directly between the two browsers (WebRTC). The server only passes the connection setup and keeps the history in `data/calls.json`. On the same network this works out of the box. Across different networks some connections need a TURN server, which this project does not include.
- Microphone and camera need `http://localhost:3500` or an HTTPS page.

## Notifications when the site is closed
- In **Settings > Notifications** turn on "Notify me when the site is closed" and allow notifications when the browser asks. From then on, when someone writes to you (text or voice) and you are not looking at the site, the browser shows a notification with the system notification sound. Clicking it opens the conversation.
- It also works when the tab is in the background or the browser tab is closed, as long as the browser itself is running (on a phone, even when the browser is closed).
- By default the notification does not show the message text ("Open Rachel Motion Messenger to read it."). Turn on "Show the message text in notifications" if you want to see the text.
- If you look at the site (it is in front of you), no notification is sent: the page plays its own sound.
- **Stay signed in on this device** (checkbox on the sign in screen) keeps you signed in for 12 hours after closing the browser, so tapping a notification opens the chat directly. Without it, a notification link first asks you to sign in. Sign out turns notifications off for this device.
- It needs `http://localhost:3500` or an HTTPS page, and internet access for the server (the notification travels through Google, Mozilla, Apple or Microsoft push servers). The notification sound is the one set in your system; the site cannot choose a custom sound.
- On iPhone, Safari only supports this for sites added to the Home Screen.
- The server creates its own key pair on first start (`data/vapid.json`). Keep `data/` private. Optional: set `VAPID_SUBJECT=mailto:you@yourmail.com` before starting the server.

## Message history
- Every conversation is saved in `data/messages.json`. When you open a chat, the latest 200 messages are loaded; the history stays after reloads, restarts and when you are offline.

## Files
- `client/index.html`: sign in and create account screen
- `client/chat.html`: the messenger
- `client/js/theme.js`: chat colors (themes and custom colors)
- `client/js/session.js`: the signed in session (stay signed in)
- `client/sw.js`: shows notifications when the site is closed
- `server.js`: server and chat
- `auth.js`: accounts, password hashing, session tokens
- `messages.js`: saving and reading private messages
- `voice.js`: checking and saving voice messages
- `calls.js`: call history
- `push.js`: notifications when the site is closed (encryption and sending)
- `chat.js`: chat events (send, history, search, online status, typing, calls)
