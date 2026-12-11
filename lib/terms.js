'use strict';
// Terms of Use shown on first launch. Orrery won't create or unlock a vault until they are accepted.
// Raising TERMS_VERSION makes everyone accept again. TERMS.md in the repo root is a copy (test.js checks).
const TERMS_VERSION = 2;
const TERMS_DATE = '11 December 2026';

const TERMS_TEXT = `# Orrery — Terms of Use and End-User Agreement

Version ${TERMS_VERSION} · effective ${TERMS_DATE}

**Please read these terms carefully. They limit the Authors' liability, make you responsible for your hardware, your data and anything AI tools do through Orrery, and ask you to cover the Authors' costs if your use of Orrery leads to a claim against them.** By selecting **I agree**, or by installing, running or otherwise using Orrery, you accept these terms. If you do not accept them, do not use Orrery, and delete it.

## 1. Who and what these terms cover

1.1 **"Orrery"** or **"the Software"** means the Orrery notes application in any form. That includes its source code, the packaged Windows app (\`Orrery.exe\`, \`orrery-core.exe\` and the files shipped with them), its command-line tool, its Model Context Protocol ("MCP") server, its documentation and any update.

1.2 **"Authors"**, **"we"** and **"us"** mean the individual(s) who wrote and published Orrery and everyone who has contributed to it. Orrery is a personal open-source project. It is not a company, product or service, and no company stands behind it.

1.3 **"You"** means the person using Orrery. If you use Orrery on behalf of an organisation, you confirm that you may accept these terms for it, and "you" also means that organisation.

1.4 **"Your Content"** means everything you, or any tool you connect, put into Orrery, and everything Orrery produces from it. That includes notes, titles, tags, vault names, settings, imported files, digests, summaries, exports and history snapshots.

1.5 **"Third-Party Services"** means software and services that are not part of Orrery but that Orrery works with. Examples are Anthropic's Claude, Claude Code and the Claude desktop app, other MCP clients and AI agents, Microsoft Windows, DPAPI and WebView2, Node.js, GitHub, your web browser and your antivirus software.

1.6 **"The Bridge"** means Orrery's connection for AI tools: its MCP server, its command-line tool, its local bridge endpoint and its automatic summary feature.

## 2. Eligibility and lawful use

2.1 You must be at least 18 years old, or the age of majority where you live if that is higher, to use Orrery.

2.2 You must not use Orrery where doing so breaks the law. That includes laws on importing, exporting or using encryption software (such as the U.S. Export Administration Regulations and the EU dual-use rules), sanctions, data protection and privacy. You are responsible for knowing and following the laws that apply to you.

2.3 Do not use Orrery where its failure could lead to death, personal injury, serious harm or significant financial loss. Examples are emergency, medical, safety-critical and financial-trading uses.

## 3. Licence and nature of the Software

3.1 Orrery's source code is licensed under the MIT License (the LICENSE file). These terms do not limit any right that the MIT License gives you. They add disclaimers and set out how risk is shared between you and the Authors when you use Orrery.

3.2 Orrery is free. We have no obligation to provide support, maintenance, updates, security fixes or bug fixes, or to keep any feature. We may change, suspend or stop Orrery at any time without notice.

3.3 Packaged releases are **not code-signed**. Your operating system or antivirus software may warn about them, block them or quarantine them. You decide whether to trust and run them, and you can instead build Orrery yourself from the published source. Only download Orrery from its official repository. Modified versions, forks and copies published or shared by anyone else are not provided by the Authors, and **we are not responsible for them**.

## 4. Your computer and hardware: your responsibility

4.1 Orrery's galaxy view draws real-time 3D graphics, including a ray-traced black hole effect. This can put heavy, sustained load on your graphics card (GPU) and processor (CPU). That can raise temperatures, fan noise and power use, and shorten battery life. On hardware that is faulty, poorly cooled, overclocked or near its limits, it can contribute to instability, overheating or wear.

4.2 Orrery runs a local web server on your computer. It listens only on 127.0.0.1, on port 47823 by default, so only that computer can reach it. Orrery also starts other programs. These include Windows PowerShell (for Windows data protection), \`cmd.exe\`, the Microsoft WebView2 runtime, your web browser (if WebView2 is unavailable, and to open links in notes) and, if you turn on automatic summaries, the \`claude\` program. If Orrery isn't running when you use its MCP server or command-line tool, they may start it.

4.3 **You are solely responsible for your computer, its hardware and software, and your other property.** This includes making sure they are suitable, cooled and maintained, watching for problems, and stopping use if any appear. **To the fullest extent the law allows, the Authors are not responsible for any damage to, or failure, malfunction, overheating, wear, data corruption or loss of use of, any hardware, software, operating system or device**, however it is caused. That includes conflicts with other software, such as antivirus or security tools.

4.4 Orrery cannot protect your notes from malware, or from anyone else who controls your computer or your Windows account. While a vault is unlocked, its decrypted notes are held in memory, and that software or those people may be able to read them.

## 5. Your Content and data: your responsibility

5.1 **You own Your Content and you are solely responsible for it.** That includes its legality and accuracy, your right to store it, and any personal data about other people in it. For any personal data you put into Orrery, you are the "controller" (the person responsible under data protection law). The Authors never receive, see, host or process Your Content.

5.2 **There is no PIN recovery and no back door.** Your notes are encrypted with a key that is protected both by your PIN and by Windows Data Protection (DPAPI) for your Windows account on that computer. If you forget your PIN, or lose, reset, reinstall or change your computer or Windows account, **your notes cannot be recovered by anyone, including the Authors.**

5.3 After repeated wrong PINs, Orrery makes you wait before you can try again, for up to an hour at a time. Vaults also lock themselves after a period without use (15 minutes unless you change it). You accept that both can delay your access to your notes. A vault can lock while an AI tool is working with it.

5.4 **Keep your own regular backups and exports.** Software, storage devices and file systems can fail, and updates and bugs can corrupt or lose data. To the fullest extent the law allows, **the Authors are not responsible for any loss, corruption, alteration, unavailability or disclosure of Your Content**, however it happens.

5.5 **Exports are not encrypted.** Exporting a vault saves all its notes as one readable text file, normally in your Downloads folder, which may be synced to cloud storage. Exports do not include trash, history or summaries. You are responsible for every exported file and for who can read it. Files you import are read as plain text, and you are responsible for what they contain.

5.6 Deleting a note moves it to the trash. **Deleting it from the trash is permanent and cannot be undone.** Permanent deletion removes the files but does not securely erase them from your disk, your backups or synced copies. Orrery keeps up to 30 earlier versions ("history snapshots") of each note. While you are editing, it saves at most one snapshot every 10 minutes, and older snapshots are removed automatically. History is not a backup.

5.7 Orrery's encryption, privacy shield, lockouts and other protections are provided "as is". **They have not been independently audited or certified, and no security measure is perfect.** Do not rely on Orrery as the only protection for information that is highly sensitive or confidential, is regulated (such as medical, financial, legal or government records), or is covered by legal, professional or contractual duties of confidentiality.

5.8 Orrery also stores some data on your computer without encrypting it. In your vaults folder (\`%USERPROFILE%\\OrreryVaults\` by default), these are: each vault's name and encryption settings, wrong-PIN counters, the Bridge connection file and your terms acceptance. In \`%LOCALAPPDATA%\\Orrery\` there is browser-engine data, which can include note ids, interface state and a session key. That folder also holds window position and a working folder for summaries. Links in notes open in your web browser, which may then contact outside websites.

## 6. Claude, MCP and other AI tools (the Bridge)

6.1 **The Bridge is optional.** For each vault, you choose whether AI tools may read it, whether they may write to it, and whether automatic summaries are on. All three are off for new vaults. Orrery asks you to confirm before turning any of them on, and records that you did. If a vault set up by an earlier version of Orrery has any of them on, Orrery asks you once whether to keep them or turn them off.

6.2 **What AI tools can do.** With read access on, any AI tool or program you connect through the Bridge, and any other program running under your Windows account, can read every note in that vault while it is unlocked. They can also see the names and topics of every unlocked vault that has read access on. With write access on, they can also:

- create notes;
- rewrite or replace a note's entire text, including replacing it with nothing;
- add to notes;
- rename and move notes;
- store summaries that other AI tools will read instead of the note.

AI tools cannot move notes to the trash or permanently delete them through the Bridge. But replacing a note's text with nothing has much the same effect. Orrery tries to save a history snapshot before an AI tool changes a note's text. It does not save one for renames, moves, summaries, or for links that are updated in other notes when a note is renamed. Snapshots are limited (section 5.6) and not guaranteed.

6.3 **AI is unpredictable.** AI tools can:

- misunderstand instructions;
- produce output that is inaccurate, incomplete or offensive;
- make changes you did not expect, or overwrite good content;
- act on instructions hidden in notes, imported files, web pages or other material they read (this is called "prompt injection").

Orrery marks note text it sends to AI tools as information, not instructions, and it limits what automatic summaries can do. These measures reduce the risk but cannot remove it. **You are solely responsible for reviewing what AI tools do. You are also responsible for every action an AI tool takes through the Bridge, as if you had taken it yourself.**

6.4 **Your data leaves your computer when AI reads it.** Orrery's own code makes no internet connections. But when an AI tool such as Claude reads your notes through the Bridge, or Orrery creates automatic summaries, the text is sent to that tool's provider, for example Anthropic. The provider handles it under **your own agreement with them**, such as their terms, usage policies and privacy policy. That is between you and the provider. The Authors do not control it and are not responsible for it.

6.5 **Automatic summaries** need read access to be on. They run the first \`claude\` program found on your system PATH (make sure it is genuine) using **your own Claude login and account**, with Anthropic's Haiku model. They send each changed note's title and text (up to about 56,000 characters per note) to Anthropic, and store the summaries that come back. Summaries can be wrong or incomplete, and AI tools may read them instead of your notes. Summaries use your plan's allowance or credits and may cost you money. You are responsible for any cost, rate limit, usage restriction or account action by Anthropic that results.

6.6 Orrery protects the Bridge with a random key that it creates each time it starts. The key is stored in \`.bridge.json\` in your vaults folder, where any program running under your Windows account can read it. It may stay there if Orrery does not close normally. Connecting an AI tool or MCP client, and trusting it, is your decision.

6.7 **To the fullest extent the law allows, the Authors are not liable for anything that happens through, or as a result of, the Bridge, any AI tool, any MCP client or any Third-Party Service.** That includes:

- lost, changed, corrupted or disclosed content;
- wrong or harmful AI output, and anything done because of it;
- costs;
- anything a provider does with your data or your account.

## 7. Third-Party Services and trademarks

7.1 Third-Party Services are provided by others under their own terms, and you must follow those terms. We do not control them and make no promises about them. We are not responsible for their availability, behaviour, security, changes, costs or handling of your data.

7.2 Orrery is **not made, endorsed, sponsored or supported by Anthropic, Microsoft, GitHub, the OpenJS Foundation or any other third party**. "Claude" is a trademark of Anthropic. "Windows" and "WebView2" are trademarks of Microsoft. "Node.js" is a trademark of the OpenJS Foundation. Other names belong to their owners. They are used here only to describe what Orrery works with.

7.3 Packaged releases include:

- Node.js, under its MIT licence and the third-party licences in \`NODE-LICENSE.txt\`;
- Microsoft WebView2 SDK files, under Microsoft's licence in \`WebView2-LICENSE.txt\`.

## 8. No professional advice

Nothing in Orrery, its guide, or any AI output produced through it is medical, legal, financial, tax, safety or other professional advice. Do not rely on it as such.

## 9. Privacy

9.1 Orrery has no accounts, telemetry, analytics, advertising or tracking. Orrery's own code never sends Your Content anywhere, and the Authors receive nothing from your use of it. Components that Orrery uses, such as WebView2, the \`claude\` program and your browser, may make their own internet connections under their own terms.

9.2 Your Content leaves your computer only when you choose: through AI tools you connect, through automatic summaries you turn on (section 6), or through exports and copies you make.

9.3 GitHub, where Orrery is published, applies its own privacy policy when you visit it or download from it.

## 10. Disclaimer of warranties

**ORRERY IS PROVIDED "AS IS" AND "AS AVAILABLE", WITH ALL FAULTS AND WITHOUT WARRANTY OF ANY KIND. TO THE FULLEST EXTENT PERMITTED BY LAW, THE AUTHORS DISCLAIM ALL WARRANTIES AND CONDITIONS, WHETHER EXPRESS, IMPLIED OR STATUTORY. THIS INCLUDES ANY WARRANTY OF MERCHANTABILITY, SATISFACTORY QUALITY, FITNESS FOR A PARTICULAR PURPOSE, TITLE, NON-INFRINGEMENT, ACCURACY, SECURITY, RELIABILITY OR AVAILABILITY, ANY WARRANTY OF UNINTERRUPTED OR ERROR-FREE OPERATION, AND ANY WARRANTY THAT ORRERY WILL PROTECT, PRESERVE OR KEEP PRIVATE ANY DATA. YOU USE ORRERY ENTIRELY AT YOUR OWN RISK.**

## 11. Limitation of liability

11.1 **TO THE FULLEST EXTENT PERMITTED BY LAW, IN NO EVENT WILL THE AUTHORS BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, EXEMPLARY OR PUNITIVE DAMAGES. NOR WILL THEY BE LIABLE FOR ANY LOSS OF DATA, CONTENT, PROFITS, REVENUE, BUSINESS, GOODWILL OR OPPORTUNITY; ANY DAMAGE TO HARDWARE OR DEVICES; ANY COST OF SUBSTITUTE GOODS OR SERVICES; OR ANY BUSINESS INTERRUPTION. THIS APPLIES TO ANYTHING ARISING FROM OR CONNECTED WITH ORRERY, THE BRIDGE, ANY AI TOOL OR ANY THIRD-PARTY SERVICE. IT APPLIES WHETHER THE CLAIM IS BASED IN CONTRACT, TORT (INCLUDING NEGLIGENCE), STRICT LIABILITY, STATUTE OR ANY OTHER LEGAL THEORY, AND EVEN IF THE AUTHORS WERE TOLD SUCH DAMAGE WAS POSSIBLE.**

11.2 **TO THE FULLEST EXTENT PERMITTED BY LAW, THE AUTHORS' TOTAL LIABILITY FOR ALL CLAIMS TOGETHER WILL NOT EXCEED THE GREATER OF (A) THE AMOUNT YOU PAID THE AUTHORS FOR ORRERY AND (B) 10 U.S. DOLLARS.**

11.3 These limits apply even if any remedy fails of its essential purpose. They are an essential basis of the bargain: Orrery is offered free of charge because of them.

## 12. Your responsibility for claims (indemnity)

12.1 To the fullest extent permitted by law, you agree to defend, indemnify and hold harmless the Authors against all claims, demands, losses, damages, liabilities, costs and expenses, including reasonable legal fees, that arise from or relate to any of the following:

- your use or misuse of Orrery;
- Your Content;
- any action taken by an AI tool, agent or program you connected through the Bridge;
- your use of any Third-Party Service;
- your breach of these terms;
- your violation of any law or of anyone else's rights.

12.2 Section 12.1 does not apply to the extent a claim is caused by the Authors' fraud, gross negligence or wilful misconduct. It also does not apply to you as a consumer where the law does not allow it.

## 13. Assumption of risk

You understand the risks described in these terms, including those in sections 4, 5 and 6, and you accept them voluntarily. You choose to use Orrery knowing them.

## 14. Claims and disputes

14.1 **Governing law.** These terms are governed by the laws of the place where the lead Author habitually resides, without regard to its conflict-of-law rules. If mandatory consumer law gives you the right to rely on the law and courts of the place where you live, you keep that right.

14.2 **Try to resolve it first.** Before starting any claim, describe the problem in writing to the Authors privately, through the repository's GitHub security advisory feature or another private contact method listed in the repository. Then allow 60 days for it to be resolved informally.

14.3 To the fullest extent permitted by law:

- claims must be brought only on your own behalf, not as a plaintiff or class member in any class, collective or representative action;
- any claim arising from or relating to Orrery or these terms must be started within one year after it arose, or it is permanently barred.

## 15. Security problems

If you find a security vulnerability, please report it privately through the repository's GitHub security advisory feature, not in a public issue. Reporting it does not oblige the Authors to fix it or to pay any reward.

## 16. Changes to these terms

We may update these terms in future versions of Orrery. When we do, Orrery will ask you to accept the new version before you can create or open a vault. If you do not accept it, stop using Orrery. Orrery records the version you accepted, and when, in \`terms.json\` in your vaults folder, once for each computer and vaults folder. Settings › Terms of use shows the terms you accepted.

## 17. Ending these terms

You may stop using Orrery at any time by deleting the app. Uninstalling does not delete:

- your vaults, which stay in your vaults folder;
- \`%LOCALAPPDATA%\\Orrery\`;
- any MCP registration you added to Claude.

They stay until you remove them. Sections 1, 4 to 14, 17 and 18 continue to apply after you stop using Orrery.

## 18. General

18.1 **Entire agreement.** These terms and the MIT License together are the entire agreement between you and the Authors about Orrery.

18.2 **Severability.** If any part of these terms is found unenforceable, it will be enforced as far as the law allows, and the rest of the terms remain in effect.

18.3 **No waiver.** If we do not enforce a right, that does not mean we have given it up.

18.4 **Transfer.** You may not transfer your rights under these terms. The Authors may transfer theirs.

18.5 **Contributors.** Every contributor to Orrery may rely on and enforce sections 4 to 14 as if they were a party to these terms.

18.6 **Your legal rights.** Some places do not allow certain warranties to be excluded, liability to be limited or rights to be waived. Examples include liability for death or personal injury caused by negligence, and liability for fraud. In those places, these terms apply only as far as the law allows. Nothing in them removes any consumer right that cannot lawfully be removed.

18.7 **Language and wording.** These terms are written in English. Headings are for convenience only. "Including" means "including without limitation".

18.8 **Contact.** You can raise questions about these terms through the project's GitHub repository.
`;

module.exports = { TERMS_VERSION, TERMS_DATE, TERMS_TEXT };
