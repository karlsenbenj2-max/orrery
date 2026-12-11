'use strict';
// Terms of use shown on first launch. Orrery won't create or unlock a vault until they are accepted.
// Raising TERMS_VERSION makes everyone accept again. TERMS.md in the repo root is a copy (test.js checks).
const TERMS_VERSION = 1;

const TERMS_TEXT = `# Orrery — Terms of Use

Version ${TERMS_VERSION}. Please read these terms before you use Orrery. By selecting **I agree**, you accept them. If you don't agree, don't use Orrery.

## 1. What Orrery is

Orrery is free, open-source software, released under the MIT License. It is a personal project. It is not a commercial product or service, and no company stands behind it. It runs only on your own computer.

## 2. No warranty

Orrery is provided **"as is" and "as available"**, without warranty of any kind, express or implied. This includes, without limitation, warranties of merchantability, fitness for a particular purpose, non-infringement, accuracy, security and uninterrupted or error-free operation. You use Orrery entirely at your own risk.

## 3. You are responsible for your computer and hardware

- Orrery's galaxy view renders 3D graphics in real time and can put sustained load on your graphics card (GPU) and processor. That can raise temperatures, fan noise and power use, and reduce battery life.
- **You are solely responsible for any damage to your hardware, software, operating system or other property** that results from installing or using Orrery, including overheating, wear, instability, crashes or conflicts with other software (for example antivirus software).
- You are responsible for making sure your computer is suitable and properly cooled, and for stopping use if you notice problems.

## 4. You are responsible for your data

- Your notes are encrypted with a PIN that only you know. **There is no PIN recovery.** If you forget your PIN, or lose this Windows account or PC, your notes cannot be recovered by anyone.
- Software can have bugs that corrupt or lose data. **Keep your own regular backups and exports.** The authors are not responsible for any loss, corruption or disclosure of data.
- Orrery's encryption has not been independently audited. Do not rely on it as your only protection for information that is highly sensitive, regulated (such as medical, financial or legal records) or belongs to other people.

## 5. Claude and other third-party services

- Orrery can connect to Claude (made by Anthropic) through Claude Code or the Claude desktop app. Claude access is **off by default** for each vault, and you choose whether to turn it on.
- When you turn it on, any note content that Claude reads — including the automatic summaries Orrery creates with your Claude login — is sent to Anthropic and processed under **your own agreement with Anthropic**. That is between you and Anthropic.
- Orrery is not made, endorsed or supported by Anthropic, Microsoft or any other company whose software it works with. AI output can be wrong. Check anything important before relying on it.

## 6. Limitation of liability

To the maximum extent permitted by law, in no event will the authors, contributors or copyright holders be liable for any claim, damages or other liability — whether direct, indirect, incidental, special, consequential or exemplary, and whether in contract, tort (including negligence) or otherwise — arising from, out of or in connection with Orrery or its use. This includes, without limitation, damage to hardware, loss of data, loss of profits and business interruption, even if advised of the possibility of such damage.

Some jurisdictions do not allow certain warranties or liabilities to be excluded. In those places, the exclusions above apply to the fullest extent the law allows, and nothing here limits rights you have that cannot lawfully be limited.

## 7. Your use

You agree to use Orrery lawfully and at your own risk, and to comply with the terms of any third-party service you connect to it.

## 8. Changes

These terms may change in future versions of Orrery. If they do, Orrery will ask you to accept the new version before you continue.

## 9. Open-source license

The MIT License (in the LICENSE file) governs copying, changing and distributing Orrery's source code. These terms govern your use of the app. If the two conflict on warranty or liability, the stronger protection for the authors applies.
`;

module.exports = { TERMS_VERSION, TERMS_TEXT };
