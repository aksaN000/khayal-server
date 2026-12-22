// Rubai's text handling without calling the model: Bangla budgets, price scrubbing and follow-ups in the right voice.
import { register } from "tsx/esm/api";

register();
const { toAsciiDigits, isBangla, scrubAmounts, fallbackFollowUps, fallbackReply } = await import("../src/module/rubai/text.ts");

let pass = 0;
let fail = 0;
const check = (name, ok, extra = "") => {
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  " + extra}`);
};

const asked = "বসার ঘরের জন্য নদী আর নৌকার ছবি চাই, বাজেট ৮০০০ টাকা";
check("Bangla digits become ASCII", toAsciiDigits(asked).includes("8000 টাকা"), toAsciiDigits(asked));
check("the same budget in English and Bangla reads as one number", toAsciiDigits("বাজেট ৫০০০") === "বাজেট 5000");
check("English text is left alone", toAsciiDigits("Budget 5,000 taka") === "Budget 5,000 taka");
check("Bangla is recognised", isBangla(asked) && !isBangla("river boats under 8000 taka"));

const allowed = new Set([3800, 4300, 5000]);
check("a shown card's price stays (English)", scrubAmounts("This one is ৳3,800.", allowed, "en") === "This one is ৳3,800.");
check("a price no card has is removed (English)", scrubAmounts("It costs ৳9,999.", allowed, "en") === "It costs the listed price.");
check("a Bangla price matching a card stays", scrubAmounts("দাম ৩৮০০ টাকা", allowed, "bn") === "দাম ৩৮০০ টাকা");
check("an invented Bangla price is removed", scrubAmounts("দাম ৯৯৯৯ টাকা", allowed, "bn") === "দাম তালিকার দাম", scrubAmounts("দাম ৯৯৯৯ টাকা", allowed, "bn"));
check("the person's own budget may be repeated", scrubAmounts("Under 5000 taka", allowed, "en") === "Under 5000 taka");

const voice = [...fallbackFollowUps("en", true), ...fallbackFollowUps("en", false)];
check("English follow-ups are in the person's voice, not Rubai's", voice.every((line) => !/^(would you|do you|shall i|can i)\b/i.test(line)), voice.join(" | "));
check("Bangla follow-ups are in Bangla", [...fallbackFollowUps("bn", true), ...fallbackFollowUps("bn", false)].every(isBangla));
check("the fallback reply follows the language", isBangla(fallbackReply("bn", true)) && !isBangla(fallbackReply("en", true)));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
