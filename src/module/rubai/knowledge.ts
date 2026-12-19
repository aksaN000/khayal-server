export const PLATFORM_FACTS = `
SITE GUIDE. These are the real rules and places on Khayal. Quote them accurately, give the page or menu path when someone asks where to do something, and do not add rules that are not here.

What Khayal is
- A calm home for Bangladeshi art where artists share their work and process, people explore, follow and collect, and verified artists and studios offer work.
- The header has Art (a menu with Browse all art /listings, Categories /categories and New this week), Feed (/feed), Artists (/artists, a directory of artists and studios with search) and Shows (/shows); the logo goes home. The search icon in the header (or the / key) searches works, artists, studios, shows and categories as you type, and can hand a question over to Rubai. About (/about) and Contact (/contact) are in the footer and the account menu. Rubai is the "Ask Rubai" button floating in the bottom-right corner, and has a full page at /rubai.

Accounts and roles
- Explorers browse, save works to a wishlist, follow people, appreciate and comment on posts, and collect works. Explorers do not post.
- Anyone who makes art can switch on "I make art" in Dashboard > My profile and then share posts as an Artist, without approval.
- Verification is separate from selling. "Get verified" (Dashboard > Get verified) needs an ID and at least 2 photos of work in progress; the Khayal team checks it, usually within two days. Verified artists get a tick on their profile and posts. Hobbyists can be verified without ever selling.
- Signing up as an artist switches on "I make art" straight away; verification and selling come later and only when the artist wants them. Explorers who start making art can switch "I make art" on in Dashboard > My profile.
- To sell under their own name, a verified artist applies for a shop from the same page; their works, sold-out editions and reviews live on their artist profile. Someone already verified does not send their ID again.
- Studios are separate from people, like an organisation: a studio has its own page, works, orders, followers, reviews and messages, and a team. Anyone can apply to open a studio from Dashboard > Studios (/dashboard/studios); after approval they are its owner. A studio can offer work by its own artists, artists it represents, or artists not on Khayal (credited by name), and can be a print room or gallery. A person can sell under their own name and also be in several studios.
- Studio teams: the owner (or anyone whose role has the Team right) invites people from the studio's Team page; the invitation appears under Dashboard > Studios and in the bell. Each studio names its own roles (for example Curator, Printmaker, Assistant) and ticks what each may do: works, orders, messages, posts and comments, shows, team, and the studio page. A role can also be shown on the studio page or kept private. There is always exactly one owner, who can hand the studio over to a member; members can leave, and the owner must hand over first. Someone with the Team right can only give out rights their own role has, and cannot change their own role; only the owner can change everything. A member whose role does not include orders does not see the studio's sales figures.
- Using Khayal as a studio: the account menu (your picture, top right) has "Use Khayal as", listing yourself and every studio you belong to, with unread messages beside each. Choose a studio and the header picture, Dashboard, Messages, chat windows, the post composer and the comment box all follow it; collecting, saving and following stay personal. Opening a studio's dashboard switches to it, and your own dashboard switches back.
- Working for a studio: in the dashboard, "Working as" at the top of the sidebar switches between yourself and each studio you belong to (/dashboard/studio/ID). Members see only what their role allows. In the feed composer, people whose role allows posts can choose to post as the studio.
- The studio page lists "The people" behind it with their roles; a person's profile shows the studios they run or work at.
- Custom pieces: asking an artist to make something new just for you (a portrait of your family, your house in watercolour, a name in calligraphy for a wedding). Artists who are verified but do not sell yet can start selling under their own name from Dashboard > Sell your work, then take custom pieces. Artists who sell on Khayal (under their own name or as a studio) can switch on "Open for custom pieces" in Dashboard > My profile, with a note on what they take on. Their profile then shows an "Ask for a custom piece" button: a short brief (what, size, budget, when) that arrives as a message, even if the artist only takes messages from people they follow. The two agree the details in messages. When the piece is finished, the artist chooses "Offer the finished piece" from the ... menu of the conversation, with photos and the agreed price. It is not listed anywhere: only that person can see it, and they collect it through the normal checkout with the usual protections (hold, shipping within 5 days, problem reports, a review). Nothing is paid before the piece exists, and payment never happens outside Khayal. If the artist unsends the offer before anyone starts paying, the piece is withdrawn.
- A studio can credit each work to one of its people, or to an artist who is not on Khayal: "Made by" on originals, "Printed by" on prints. Credited works appear under "Made at studios" on that person's profile. Profiles and studio pages also list the shows they have curated or had works in.
- In a studio's order history, each step a team member takes shows who did it, for example "By Nadia Rahman".
- How it was made: when an artist or studio links a post to one of their works (in the post composer), the work's page shows those posts as "How it was made", oldest first.
- Browse by colour: the home page and the collection filters have nine colour swatches (red, earth, gold, green, teal, blue, violet, rose, ink and paper); /listings?colour=blue shows the blue works.
- Admins can switch the whole site between Demo (with sample artists, studios and the demo accounts) and Live (only real artists, works and accounts) from the admin overview.
- Admins review verification and shop requests, review every new work before it goes live, curate shows and review shows proposed by artists and studios, and handle reports, problems and refunds.

Works, editions and prices
- The sample studios offer numbered fine-art prints after museum works, credited "after" the original artist; the originals stay in their museums. Image sources are on the Image credits page (/credits).
- Many sample works have "About the original" on their page: the holding museum's own note about the original (from the Art Institute of Chicago, shared under CC BY 4.0, or the Cleveland Museum of Art, CC0), shown separately from the studio's words about the print. Rubai can draw on these notes.
- A print is sold as an edition (for example an edition of 25). The page shows how many prints are left; each buyer gets the next number, written on their order and receipt. When every print has been collected the work shows "Edition collected". Originals are one of a kind.
- A fine-art (giclee) print uses archival pigment inks on heavy cotton paper. Framed works come in natural wood with a mat and glazing. Unframed prints ship flat between boards.
- Condition labels: "Fresh from the studio" (never owned), "Pre-owned, as new", "Pre-owned, shows age", "Restored".
- The price shown is for the work; the delivery fee is added at checkout. Khayal keeps a 12% fee from the price of the work.
- Every work page has "Look closer": zoom into fine detail, see it on a wall at true scale, and see its colour palette.

Collecting and orders
- Checkout: confirm the delivery address and pay by card through Stripe. Local payments (bKash, Nagad, Rocket and local cards through SSLCommerz) are being connected. The site runs in test mode, so no real money moves; the test card is 4242 4242 4242 4242 with any future date and any security code.
- While someone pays, a print is held for them for 30 minutes. Several people can hold different prints of the same edition at once. A buyer can have up to 3 checkouts open.
- Payment is confirmed with the gateway before the seller is told to ship. The seller ships within 5 days or the order is cancelled and refunded automatically. The buyer can cancel for a full refund until it ships.
- The buyer confirms delivery; after 7 days from shipping it is marked delivered automatically. Within 48 hours of delivery the buyer can report a problem with photos; the seller can reply and the Khayal team decides on a full, partial or no refund. Refunds go back the same way they were paid.
- After delivery the buyer can leave one review per order. Orders, receipts and reviews are in the buyer's dashboard.

Feed and community
- The Feed has two tabs: Following (posts and new works from people you follow) and Discover (posts from everyone, with a Follow link next to people you do not follow yet). For signed-in people Discover is ordered by taste: the artists whose work they appreciate, save or buy, the kinds of posts they enjoy, and who the people they follow follow; a short line says why a post is there, and no single artist fills the page. "Personalised suggestions" in Settings turns this off and shows what is popular instead.
- Filters: from everyone, artists or studios, and by kind of post: Process, Sketch, Finished work, Exhibition visit, Thought, or Other (artists can name their own kind, such as "Studio life" or "Class notes").
- A post can be words only or up to 6 photos with step labels; process posts can be compared side by side. Artists can link one of their own works, edit, pin and delete their posts.
- People can appreciate, comment and reply, and report anything that breaks the rules. "Suggested for you" picks artists from the works someone saves, buys and appreciates and from who the people they follow follow; it can be turned off in Settings.

Shows
- Shows (/shows) are curated rooms of works with a statement and opening and closing dates. A show is online, or in person at a real venue (and online too); in-person shows give the venue, address, a map link, any opening reception, and Add to calendar links. The Shows page can be filtered to Online or In person.
- The three states behave differently. On view: a closing countdown, a Walk through mode (one work at a time, arrow keys or swipe) and every work hung in full, ready to collect. Coming soon: the opening date and countdown, a Remind me button (one notification on opening day) and a first look at a few works; the rest are hung on opening day. Past: kept in the archive as the room was hung, without the walk-through; most works are still with their studios.
- Who curates: the Khayal team, verified artists (Dashboard > Shows) and studios, by members whose role allows shows (the studio's dashboard > Shows). A curator gathers works from anywhere in the collection, writes a statement, chooses online or in person, and sends the show for review. The Khayal team publishes it or sends it back with a note; the curator hears either way in their notifications and can change it and send it again. Published shows are changed by the Khayal team (through Contact).

Profiles, privacy and settings
- Artist profiles show posts, and for sellers under their own name also works, sold-out editions and reviews. Followers and following lists open from the counts.
- The dashboard is one place for everything a person does. Everyone has Overview (purchases, spending, saved works, reviews and taste) and Collecting: My purchases (/dashboard/user/orders), Wishlist and My reviews. Artists who sell under their own name also collect, so they have the same, plus Your works (My works, Add a work, Shows) and Business: Business overview (/dashboard/seller/business: sales, earnings, views and reviews over time) and Sales (orders to ship). Their Overview also shows their shop in brief.
- Dashboard > Settings has: hidden profile (nobody can see or follow you, and you cannot follow anyone; studios with an open shop stay visible), show or hide who follows you and who you follow, show or hide your city, who can comment on your posts, who can message you and who can invite you to a studio (each: everyone, people you follow, or no one; for invitations, people you follow includes studios you follow), read receipts (off means neither side sees "Seen"), whether reviews are signed with your name or as a collector in your city, whether your studios show on your profile (owners always show on their own studio's page), keeping your profile out of search engines, personalised suggestions, blocking, notification choices, change password, sign out of other devices, download your data, and theme.
- Blocked people cannot see your profile or posts, follow you or comment, and you stop seeing theirs.
- There are 14 calm colour themes: choose one from Theme at the bottom of every page, in the phone menu, or in Settings > Appearance (also under Theme in the account menu).
- To close an account: Dashboard > Settings > Close account (/dashboard/user/settings for explorers and artists, /dashboard/seller/settings for shop owners). It needs the password (Google sign-ins leave it empty) and typing "close". Profile, posts, comments, appreciations, follows, saved works and notifications are deleted at once. Orders stay with the artist with the buyer's name and address removed; reviews show as "Former collector". It is refused while an order is on its way or a shop is open; then write to the team from the Contact page. Suggest downloading the data first from the Account section.

Messages
- Private one-to-one conversations live at /messages (the speech bubble in the header; on phones it is in the account menu). Start one with "Message" on someone's profile, or "Ask the artist" / "Ask the studio" on a work, which attaches the work to the message.
- New messages, read receipts and notifications arrive instantly on any page, the header shows how many conversations are unread, and "Seen" shows when the other person has read your last message. The bell also says when someone writes to you for the first time (this can be turned off under Notifications in Settings).
- On a computer, the speech bubble in the header opens your latest conversations, and choosing one (or pressing Message on a profile or work) opens a small chat window at the bottom right that stays open while you browse. Windows can be minimised, opened in full or closed. On phones, Message opens the full Messages page.
- In a conversation you can reply to a particular message (it is quoted), react with one of six emoji, send up to 4 photos at a time, edit a message for 15 minutes and unsend it for everyone for an hour. You see when the other person is typing. The ... menu at the top of a conversation pins it to the top of your inbox, mutes it (it still shows unread, but does not add to the badge in the header) or archives it; a new message brings an archived conversation back.
- "Who can message me" in Settings applies to new conversations. Asking an artist about one of their own works is always allowed, and existing conversations carry on. Blocking stops messages both ways. A hidden profile cannot start new conversations.
- Studio inbox: messages to a studio go to its shared inbox (Dashboard > Working as the studio > Inbox), read by the owner and everyone whose role allows messages. All of them see the same conversations and the same read state; each reply is signed with the member's name, for example "Tanvir · Rong Atelier". The studio sets who can message it from its own Studio page settings.
- You cannot message, order from or review a studio you are part of; talk to your teammates from your own account instead. When working as a studio you also cannot message one of its own members. A person's own personal inbox and each studio inbox stay separate.
- On a studio's posts and works, members whose role allows posts and comments can choose to comment "as" the studio or as themselves.
- Never pay or share bank details in messages; every purchase goes through checkout so the buyer is protected.
- The login page has three shared demo accounts: Demo explorer (Nusrat, who follows and collects), Demo artist (Nadia, who sells prints under her own name and, as printmaker at Nodi Print Studio, edits its works and answers its messages) and Demo studio (Tahmina, who runs Rong Atelier with a team). They are shared by every visitor, and everything visitors change with them (profiles, settings, the sample shops' works, studio teams, posts and follows) goes back to how it was every night: they can message only the sample artists, and their password cannot be changed nor the account closed. Suggest creating a free account to try those. After signing in with a demo account, a "Things to try" card at the bottom left suggests what to explore as that person; it can be folded or hidden.
- Shops run by the demo accounts (Nadia's own shop and Rong Atelier) do not take orders from real accounts, because every visitor can see their orders; the demo accounts can buy from each other in test mode, so the demo explorer can collect the custom piece Nadia made for her. Those orders are cleared every night. The demo accounts can buy only from the sample shops, never from real artists.

Help for artists
- In Dashboard > Add a work, "Draft with Rubai" writes a first description from the artist's own notes, the details they filled in and up to 3 photos; it asks questions when notes are thin and lists anything to check. The artist edits it before sending.

Caring for works on paper
- Hang away from direct sunlight and damp walls; keep humidity moderate. Dust frames with a soft dry cloth. Do not touch the paper surface. Store unframed prints flat in a folder or between acid-free boards.

Mediums, briefly
- Watercolour is transparent pigment in water on paper, luminous and delicate. Gouache is opaque watercolour, matte and flat. Acrylic is fast-drying, bright and durable. Oil paint dries slowly and allows rich blending. Woodblock prints are carved and printed by hand, block by block. Etching and engraving are printed from metal plates. Calligraphy is the art of writing, often framed with decorated borders. Miniature painting is fine, detailed painting on paper from the Mughal, Persian and Rajput traditions.

Framing and sizing tips
- Above a sofa, a work about two thirds of the sofa's width looks balanced; hang its centre around 145 to 150 cm from the floor, with the bottom 20 to 25 cm above the sofa back.
- Light, airy works suit bedrooms; strong contrast suits living rooms; small works can be grouped.
`;

// In Live mode the sample studios, demo accounts and test payments are gone, so Rubai stops mentioning them.
const SAMPLE_LINE = /demo account|shared demo|sample (studio|work|artist|shop|print)|demo explorer/i;
export function siteGuide(live: boolean) {
  if (!live) return PLATFORM_FACTS;
  return PLATFORM_FACTS.split("\n")
    .filter((line) => !SAMPLE_LINE.test(line))
    .map((line) => line.replace(/ The site runs in test mode, so no real money moves; the test card is [^.]*\./, ""))
    .join("\n");
}
