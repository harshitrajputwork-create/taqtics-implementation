# Send a template as a reply in an existing Gmail thread

Status: draft for approval (2026-11-18)

## Why

Often a conversation with the client is already running in the sender's Gmail.
Sending a template as a brand-new email splits the conversation. The team wants to
pick that thread in the compose box and send the template as a reply inside it, so
the client sees it in the same conversation.

## How it works today

- Connect Gmail asks only for `gmail.send` (plus `openid email`). The app cannot
  read the mailbox.
- `sendEmailAction` sends one separate new email per ticked contact through the
  Gmail upload endpoint (`uploadType=media`), records one `sent_emails` row per
  contact and logs each on the HubSpot deal.
- `buildMime` writes From, To, Subject and the body parts; it has no Cc,
  In-Reply-To or References headers.

## Goals

1. **Read access.** Connect Gmail asks for `gmail.send` and
   `https://www.googleapis.com/auth/gmail.readonly` together. A connection that lacks
   either is refused like the existing missing-send case, with its own message. People
   already connected with send only are asked to reconnect once: the compose box and
   the Templates page show "Reconnect Gmail to reply in threads" for them, and plain
   new emails keep working until they do.
2. **Mode switch in the compose box:** "New email" (today's behaviour, default) or
   "Reply in a Gmail thread".
3. **Finding the thread.** In reply mode the compose box lists the sender's recent
   Gmail threads that involve any of this account's contacts' email addresses (sent
   to or received from), newest first, and offers a search box that searches the
   sender's whole Gmail with Gmail's own search syntax. Each thread shows its subject,
   the people on it, the date of the last message and a short snippet.
4. **Two reply choices** once a thread is picked:
   - **Reply all:** one reply in the thread to everyone on it, like Gmail's
     "Reply all" (the other people on the latest message, To and Cc kept apart; the
     sender's own address removed).
   - **Only ticked contacts:** one reply per ticked contact, each in the same thread,
     addressed only to that contact (today's one-per-contact behaviour, threaded).
5. **Subject.** A thread reply uses the thread's subject with "Re: " (not doubled).
   The template's own subject is ignored in reply mode, and the subject field shows
   the thread subject, read-only.
6. **Threading.** Each reply is sent into the picked thread with the thread id, and
   `In-Reply-To` and `References` set from the latest message in the thread, so it
   shows in the same conversation for both the sender and the recipients.
7. **Records and HubSpot** work as today. Each send's `sent_emails` row also stores
   the Gmail thread id and whether it was a reply. A Reply-all send is one row whose
   recipients list everyone it went to. The Emails tab marks thread replies
   ("Reply in thread").

## Non-goals

- No reading or showing the thread's messages in the app beyond the list entry
  (subject, people, date, snippet).
- No inbox sync, reply tracking or notifications.
- No forwarding, no adding new people to a thread beyond the ticked contacts.

## Anti-goals

- A reply landing as a separate email instead of inside the thread.
- Reply all sending to someone who was not on the thread, or "Only ticked contacts"
  sending to anyone else on the thread.
- The app reading more of the mailbox than needed to list and reply to threads.

## Constraints

- The Google app is Internal, so `gmail.readonly` needs no Google review.
- The Gmail `uploadType=media` endpoint cannot carry a thread id; thread replies must
  use the endpoint form that takes metadata with the message (e.g. `uploadType=multipart`
  with `{ "threadId": … }`).
- Recipients for Reply all come from the thread itself, never from the browser.
- Existing limits stay: 25 MB attachments, fill-ins checked server-side, visitors
  excluded, members send only from accounts they can edit.

## Approaches considered

- **A. Ask for send and read together in the one Connect Gmail (chosen).** One
  consent screen and one connection state; everyone reconnects once.
- **B. Ask for read access only on first use of thread replies.** Less access for
  people who never use it, but two connection states to track and explain.
- **C. Paste a Gmail thread link, no read access.** Ruled out: without reading the
  thread the app can't set the reply headers and subject Gmail needs, so replies would
  often land as separate emails.

The user picked A.

## Decided (with the user)

- Thread replies offer both Reply all and Only ticked contacts.
- The thread finder shows recent threads with this account's contacts plus a search box.
- Approach A.

## Author's calls (check while reading)

- **Fill-ins in Reply all.** One email goes to several people, so the contact-name
  fill-ins (first name, full name) are filled from the thread's main recipient (the
  first person on the latest message's To line who is an account contact), or stay
  highlighted for the sender to edit if none is a contact. All other fill-ins behave
  as today.
- **Reply all and the contact list.**
  - In Reply all the contact tick boxes are hidden, since the thread decides who receives it.
  - The server refuses a thread that has none of this account's contacts on it: "This thread has none of this account's contacts on it." This stops a client template going to an unrelated thread found through search.
- **Which message the reply follows.** The latest message in the thread that is not a draft. The thread is read with metadata only.
  - Its Message-ID gives `In-Reply-To`.
  - Its `References` chain plus its Message-ID gives `References`.
  - The subject is that message's subject, with "Re: " added if it isn't already there.
  - In "Only ticked contacts", every reply in one send uses the same parent message.
- **Reply all recipients, as Gmail does it:**
  - If the latest message was sent by someone else, To is that sender plus the message's other To addresses, and Cc is its Cc.
  - If the latest message was sent by you, To and Cc are that message's To and Cc.
  - Your own address is always removed.
- **No quoted history.** The reply body is the template only, with no quoted earlier message. Gmail and most mail apps already show it inside the conversation.
- **Recording a Reply all.**
  - `to_email` holds the To addresses joined with ", ". A new `cc_emails text[]` column holds the Cc addresses. A new `gmail_thread_id` column marks the row as a thread reply.
  - On HubSpot, the email is logged on the deal and company, and on every recipient who is an account contact and exists in HubSpot.
- **Knowing who granted read access.** `gmail_connections` gets a `scopes text` column, set at connect time. Existing rows have none, so they count as send-only and show "Reconnect Gmail to reply in threads". This is intended. `GmailStatus` gains `canReadThreads`.
- **Thread list size and window:** the 10 most recent matching threads from the last
  12 months; search returns up to 10.
- **Reconnect copy:** "Reconnect Gmail to reply in threads".

## Left to the builder

- Exact compose-box layout of the mode switch, thread list and reply choice.
- The Gmail search query used for the default list, as long as it matches goal 3.
- How the extra `sent_emails` columns are named, in a new migration.
