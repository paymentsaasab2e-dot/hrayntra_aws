"""Generate HRyantra Zoom Marketplace additional documents PDF pack."""
from pathlib import Path

from fpdf import FPDF

OUT = Path(__file__).with_name("HRyantra-Zoom-Additional-Documents.pdf")


class PolicyPDF(FPDF):
    def header(self):
        if self.page_no() == 1:
            return
        self.set_x(self.l_margin)
        self.set_font("Helvetica", "I", 9)
        self.set_text_color(100, 100, 100)
        self.cell(0, 8, "HRyantra / SAASA B2E GLOBAL PRIVATE LIMITED - Internal Policy Pack", new_x="LMARGIN", new_y="NEXT")
        self.ln(2)

    def footer(self):
        self.set_y(-15)
        self.set_font("Helvetica", "I", 8)
        self.set_text_color(120, 120, 120)
        self.cell(0, 10, f"Confidential - Page {self.page_no()}/{{nb}}", align="C")

    def _reset_x(self):
        self.set_x(self.l_margin)

    def h1(self, text):
        self._reset_x()
        self.set_font("Helvetica", "B", 16)
        self.set_text_color(17, 24, 39)
        self.multi_cell(0, 9, text)
        self.ln(3)

    def h2(self, text):
        self.ln(2)
        self._reset_x()
        self.set_font("Helvetica", "B", 13)
        self.set_text_color(30, 64, 175)
        self.multi_cell(0, 8, text)
        self.ln(1)

    def h3(self, text):
        self.ln(1)
        self._reset_x()
        self.set_font("Helvetica", "B", 11)
        self.set_text_color(31, 41, 55)
        self.multi_cell(0, 7, text)
        self.ln(1)

    def body(self, text):
        self._reset_x()
        self.set_font("Helvetica", "", 10)
        self.set_text_color(31, 41, 55)
        self.multi_cell(0, 5.5, text)
        self.ln(1.5)

    def bullet(self, text):
        self._reset_x()
        self.set_font("Helvetica", "", 10)
        self.set_text_color(31, 41, 55)
        self.multi_cell(0, 5.5, f"- {text}")


def build():
    pdf = PolicyPDF()
    pdf.alias_nb_pages()
    pdf.set_auto_page_break(auto=True, margin=18)
    pdf.add_page()

    pdf.h1("HRyantra Zoom App - Additional Documents Pack")
    pdf.body(
        "Company: SAASA B2E GLOBAL PRIVATE LIMITED (CIN: U78300MH2025PTC439025)\n"
        "Product: HRyantra (employer recruitment platform)\n"
        "Document type: Internal security, privacy, and operational policies for Zoom App Marketplace review\n"
        "Effective date: 17 November 2026\n"
        "Contact: ghodehimanshu453@gmail.com | support@hryantra.com\n"
        "Public privacy policy: https://www.hryantra.com/en/privacypolicy\n"
        "Public terms: https://www.hryantra.com/en/terms"
    )
    pdf.body(
        "Scope of Zoom integration: User-managed OAuth so recruiters can connect their Zoom account "
        "and create interview meetings from HRyantra. Zoom OAuth tokens and basic Zoom profile data "
        "are stored only as needed for this feature."
    )
    pdf.body(
        "Note: This pack does not claim SOC 2 or ISO 27001 certification. Those attestations are "
        "omitted because formal audits have not been completed."
    )

    # 1 Security
    pdf.add_page()
    pdf.h2("1. Security Policy")
    pdf.h3("1.1 Purpose")
    pdf.body(
        "Protect HRyantra systems, customer data, and third-party integration credentials "
        "(including Zoom OAuth tokens) from unauthorized access, disclosure, alteration, or destruction."
    )
    pdf.h3("1.2 Access control")
    pdf.bullet("Production systems require authenticated access and least-privilege roles.")
    pdf.bullet("Zoom Client ID/Secret and encryption keys are stored in server environment configuration, not in public repositories.")
    pdf.bullet("Application secrets are not exposed to the browser.")
    pdf.bullet("Users authenticate to HRyantra with application credentials/session tokens before connecting Zoom.")
    pdf.h3("1.3 Encryption")
    pdf.bullet("All public network traffic uses HTTPS / TLS 1.2+.")
    pdf.bullet("Zoom OAuth access and refresh tokens are encrypted at rest before storage in MongoDB.")
    pdf.bullet("Encryption keys are managed as server-side secrets.")
    pdf.h3("1.4 Application security practices")
    pdf.bullet("OAuth state validation for Zoom connect callbacks.")
    pdf.bullet("Server-side token exchange only (confidential client).")
    pdf.bullet("Input validation and authenticated API routes for integration actions.")
    pdf.bullet("Users can disconnect Zoom, which removes stored connection tokens.")
    pdf.h3("1.5 Logging and monitoring")
    pdf.body(
        "Operational logs may include request metadata and error diagnostics. Access tokens and "
        "client secrets must not be written to logs in plaintext. Security-relevant failures are "
        "reviewed by engineering."
    )

    # 2 Vulnerability
    pdf.add_page()
    pdf.h2("2. Vulnerability Management Policy")
    pdf.h3("2.1 Purpose")
    pdf.body(
        "Identify, assess, prioritize, and remediate security vulnerabilities in HRyantra application "
        "code, dependencies, and infrastructure that supports Zoom and other integrations."
    )
    pdf.h3("2.2 Sources of findings")
    pdf.bullet("Dependency updates and advisory review for Node.js packages.")
    pdf.bullet("Code review of authentication, OAuth, and token-handling changes.")
    pdf.bullet("Cloud/provider security notices and configuration reviews.")
    pdf.bullet("User or partner-reported security issues.")
    pdf.h3("2.3 Severity and response targets")
    pdf.bullet("Critical (active exploitation / token exposure): begin containment immediately; aim to remediate within 72 hours.")
    pdf.bullet("High: remediate or mitigate within 14 days.")
    pdf.bullet("Medium/Low: schedule in normal release cycles.")
    pdf.h3("2.4 Tracking")
    pdf.body(
        "Vulnerabilities are tracked in engineering work management tools until fixed or accepted "
        "with documented risk owner approval."
    )

    # 3 Privacy
    pdf.add_page()
    pdf.h2("3. Privacy Policy (Zoom-relevant summary)")
    pdf.body(
        "The full public Privacy Policy is published at https://www.hryantra.com/en/privacypolicy "
        "and forms part of this submission by reference."
    )
    pdf.h3("3.1 Zoom data we process")
    pdf.bullet("Zoom OAuth access token and refresh token.")
    pdf.bullet("Basic Zoom user profile fields needed for the connection (for example user id, name, email).")
    pdf.bullet("Meeting identifiers and join URLs created for HRyantra interviews.")
    pdf.h3("3.2 Purpose of processing")
    pdf.body(
        "Enable recruiters to connect their own Zoom account and create/manage interview meetings "
        "from HRyantra. Zoom data is not sold and is not used for advertising."
    )
    pdf.h3("3.3 Sharing")
    pdf.body(
        "Zoom tokens are used by HRyantra backend services to call Zoom APIs on behalf of the "
        "authorizing user. We do not share Zoom tokens with unrelated third parties. Disclosure may "
        "occur if required by law or to protect the Service."
    )
    pdf.h3("3.4 User control")
    pdf.body(
        "Users can disconnect Zoom from HRyantra Settings. Disconnect removes stored Zoom OAuth "
        "connection tokens for that user. Users may also remove the app from Zoom account settings."
    )

    # 4 Data retention
    pdf.add_page()
    pdf.h2("4. Data Retention / Protection Policy")
    pdf.h3("4.1 Retention")
    pdf.bullet("Zoom OAuth tokens: retained while the integration remains connected.")
    pdf.bullet("On disconnect or token revocation: tokens are deleted or invalidated in our systems.")
    pdf.bullet("Interview meeting metadata (meeting id, join URL, schedule fields): retained with the related HRyantra interview/job workflow records per customer account retention practices.")
    pdf.bullet("Backups: may retain encrypted snapshots for a limited operational recovery window, then rotate.")
    pdf.h3("4.2 Protection")
    pdf.bullet("Tokens encrypted at rest; secrets restricted to production servers.")
    pdf.bullet("Database access limited to authorized backend services and administrators.")
    pdf.bullet("Principle of least privilege for production credentials.")
    pdf.h3("4.3 Deletion requests")
    pdf.body(
        "Customer or user deletion requests for account/integration data are handled through "
        "support channels (support@hryantra.com / privacy contacts listed on the public privacy policy). "
        "Zoom connection data is removed when the user disconnects or the account is deleted according to product workflows."
    )

    # 5 Incident
    pdf.add_page()
    pdf.h2("5. Incident Management and Response Policy")
    pdf.h3("5.1 Definition")
    pdf.body(
        "A security incident includes unauthorized access to systems, exposure of Zoom or other OAuth "
        "tokens, credential leaks, ransomware, or confirmed data breach affecting customer data."
    )
    pdf.h3("5.2 Response steps")
    pdf.bullet("Detect and confirm the incident.")
    pdf.bullet("Contain: revoke exposed secrets/tokens, rotate Zoom Client Secret if required, disable affected access.")
    pdf.bullet("Eradicate and recover: patch root cause, restore clean services.")
    pdf.bullet("Notify affected customers and, where legally required, regulators within applicable timelines.")
    pdf.bullet("Post-incident review: document root cause and preventive actions.")
    pdf.h3("5.3 Contacts")
    pdf.body(
        "Primary security contact: ghodehimanshu453@gmail.com\n"
        "Support: support@hryantra.com"
    )

    # 6 Infrastructure / dependency
    pdf.add_page()
    pdf.h2("6. Infrastructure / Dependency Management Policy")
    pdf.h3("6.1 Infrastructure")
    pdf.bullet("HRyantra production API is served over HTTPS (api2.hryantra.com).")
    pdf.bullet("Frontend employer app is served over HTTPS (employers.hryantra.com).")
    pdf.bullet("MongoDB hosts application data including encrypted Zoom tokens.")
    pdf.bullet("Environment secrets are configured per environment (development/testing/production).")
    pdf.h3("6.2 Dependencies")
    pdf.bullet("Application dependencies are managed via package manifests (e.g., package.json / pnpm).")
    pdf.bullet("Security-relevant dependency updates are prioritized for auth, crypto, and HTTP stacks.")
    pdf.bullet("Unused or abandoned packages are avoided when practical.")
    pdf.h3("6.3 Zoom dependency surface")
    pdf.body(
        "Zoom is used as an external OAuth and Meetings API provider. HRyantra does not embed a "
        "Zoom Meeting SDK client app UI for this integration. Webhook event verification will be "
        "implemented if/when Zoom webhooks are enabled for production features."
    )

    # 7 Other
    pdf.add_page()
    pdf.h2("7. Other supporting information")
    pdf.h3("7.1 Certifications")
    pdf.body(
        "SOC 2: Not currently attested.\n"
        "ISO 27001 / ISO 27000 family: Not currently certified.\n"
        "These items are intentionally not claimed in this pack."
    )
    pdf.h3("7.2 Zoom scopes used")
    pdf.bullet("meeting:write:meeting - create interview meetings for the connected user.")
    pdf.bullet("meeting:read:meeting - read meeting details created for HRyantra interviews.")
    pdf.bullet("user:read:user - identify the connected Zoom user.")
    pdf.bullet("user:read:email - verify connected Zoom account email.")
    pdf.h3("7.3 Architecture reference")
    pdf.body(
        "See accompanying architecture diagram: HRyantra Zoom Integration Architecture "
        "(Browser -> Frontend -> Backend API -> Zoom OAuth/API; Backend -> MongoDB encrypted tokens)."
    )
    pdf.h3("7.4 Approval")
    pdf.body(
        "Prepared for Zoom App Marketplace Technical Design additional documents upload.\n"
        "Organization: SAASA B2E GLOBAL PRIVATE LIMITED\n"
        "Product: HRyantra\n"
        "Date: 17 November 2026"
    )

    pdf.output(str(OUT))
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    build()
