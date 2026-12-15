# Activate preview counts and post-submission reading

The notebook can display the published story and previews without these steps. It omits unavailable counts and reading buttons. The following steps activate the private data.

1. Open [Firestore Rules](https://console.firebase.google.com/project/hummingbird-4b053/firestore/databases/-default-/rules). Copy [access.rules](access.rules) **inside** the existing `match /databases/{database}/documents {` block, alongside the other collection rules. Keep all existing rules. Check that no broader rule grants reads or writes to these new collections. Publish the rules.
2. In [Daily Hummingbirds Apps Script](https://script.google.com/home/projects/1BpBmR31Uqr83lpt3sm_oUE0s3ZB6ZTDRZzhwqy7605wuxeIJUXKGRdr5/edit), add a Script file named PreviewReader, paste [PreviewReader.gs](PreviewReader.gs) and save. Select **installPreviewReader** and run it once as the project owner. Approve the Google permissions if prompted. The project needs Firestore access. This function runs a sync and creates a 15-minute trigger. It does not send emails or run the daily routine.

## Verify

Reload the notebook while signed in. Open a preview already reflected on, then choose **Read or revise your reflection**. The editor should offer buttons for each available response. Check an unsubmitted preview too. It should only offer the writing form. No test submission is necessary.

Counts include approved contributor rows in Reflections. They can lag behind approval by 15 minutes. AI Reflection and My Thoughts come from Discoveries. The reader only syncs stories in the active contributor queue. The new Firestore documents contain no contributor emails, names or submitted text. The access deadline blocks reads after expiry. Expiry does not delete the documents. The rule expects the existing contributionStories fields published and reflectionUntil, and the existing myReflections and blindReflectionRequests paths.

To stop the sync, remove its syncPreviewReader trigger in Apps Script. To disable access immediately, remove only the added rules and publish.
