/**
 * Creates a personalised welcome email for a contributor.
 * Does not send anything.
 */
function dhCreateWelcomeEmail(person) {

  const name = String(person.Name || '').trim();
  const attribution = String(
    person.Attribution || person.Name || ''
  ).trim();

  const nationality = String(
    person.Nationality || ''
  ).trim();

  const background = String(
    person.Background || ''
  ).trim();

  const linkedIn = String(
    person.LinkedIn || ''
  ).trim();

  const cardDetails = [
    name,
    nationality,
    background ? 'Background: ' + background : '',
    linkedIn ? 'LinkedIn: ' + linkedIn : ''
  ].filter(Boolean).join('\n');

  const subject = 'Welcome to Daily Hummingbird!';

  const site = 'https://lizmstephens.github.io/inspiration/';
  const installHeading = 'Install Daily Hummingbird on your phone';
  const installIntro = `You can install Daily Hummingbird directly on your phone without visiting an app store. Simply open Daily Hummingbird (${site}) and select “Install the app”.`;
  const iphone = 'iPhone: Open in Safari → Share → Add to Home Screen.';
  const android = 'Android: Open in Chrome → three-dot menu → Install app or Add to Home screen.';

  const body = `Hello!

Welcome to Daily Hummingbird, and thank you for agreeing to be part of this little experiment.

The idea is simple: to use generative AI in a more imaginative way, helping us humans to cross-pollinate ideas (hence the hummingbird!) and build unexpected connections.

If you opt into daily emails, you'll receive something that you hopefully will find interesting, surprising or inspiring. It could be science, it could be art, it could be something entirely unexpected.

I'd love you to reply with a short paragraph about what it brings to mind or how it relates to your work. There are no right answers, and you don't need any particular expertise. I'm interested in the different connections people make, and I hope you will be too!

Once you've replied, you'll receive an AI-generated reflection and my own thoughts on the same discovery, along with the scheduled publication date on the website.

WHAT HAPPENS TO YOUR REFLECTION?

Your reflection will be published alongside the discovery on the Daily Hummingbird website, attributed to you as:

${attribution}

Reflections are checked automatically before publication. Most will be published without manual review, but anything flagged by the checks will be held for review.

YOUR COLLABORATOR CARD

You'll also have a card on our Collaborators page, helping readers discover the different people and perspectives behind Daily Hummingbird.

Here's how your details will appear:

${cardDetails}

Your card will only appear once you've contributed a reflection and your card details have been approved.

If you'd like to change your attribution or any of the details on your collaborator card, please send an email to this address with "Change details" in the subject line, telling me what you'd like changed. I'll update your details before publication.

You can also request changes to or removal of a published reflection by emailing this address with "Edit reflection" or "Remove reflection" in the subject line, identifying the discovery concerned.

A FEW PRACTICAL THINGS

- There's no obligation to respond to any discovery.
- If you do reply, please write a single paragraph, followed by a blank line. Only that first paragraph will be considered for publication.
- You can unsubscribe at any time by sending an email with "Unsubscribe" in the subject line.

${installHeading}

${installIntro}

Alternatively:
- ${iphone}
- ${android}

The hummingbird will then have its own little home on your phone!

Thank you for helping me explore what happens when we bring different perspectives together!

Liz`;

  // Format the welcome email using the existing
  // Daily Hummingbird email layout.

const hummingbirdHeader = `
  <div style="
    background-color:#14263d;
    text-align:center;
    padding:4px;
    border-radius:8px 8px 8px 8px;
  ">
    <img
      src="https://lizmstephens.github.io/inspiration/assets/hummingbird-desktop-transparent.png"
      alt="Daily Hummingbird"
      style="
        display:block;
        width:100%;
        max-width:460px;
        height:auto;
        margin:0 auto;
      "
    >
  </div>
`;

let htmlBody = dhEmailLayout(
  hummingbirdHeader +
    body
      .split(/\n\s*\n/)
      .map(paragraph => {

        const text = paragraph.trim();

        // Format section headings.
        if ([
          'WHAT HAPPENS TO YOUR REFLECTION?',
          'YOUR COLLABORATOR CARD',
          installHeading,
          'A FEW PRACTICAL THINGS'
        ].includes(text)) {
          return dhSectionHeading(text);
        }

        if (text === installIntro) {
          return '<p>' + dhHtml(text).replace(
            'Daily Hummingbird (' + site + ')',
            '<a href="' + site + '">Daily Hummingbird</a>'
          ) + '</p>';
        }
        if (text === 'Alternatively:\n- ' + iphone + '\n- ' + android) {
          return '<p>Alternatively:</p><ul><li>' + dhHtml(iphone) +
            '</li><li>' + dhHtml(android) + '</li></ul>';
        }

        // Preserve line breaks and escape HTML.
        return '<p>' +
          dhHtml(text).replace(/\n/g, '<br>') +
          '</p>';
      })
      .join('')
  );

htmlBody = htmlBody.replace(
  /<h1 style="[\s\S]*?<\/h1>/,
  ''
);
  return {
    subject: subject,
    plainBody: body,
    htmlBody: htmlBody
  };
}
