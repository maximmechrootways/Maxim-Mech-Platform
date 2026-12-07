import { LegalPageShell, LegalSection } from './LegalPageShell'

export function TermsOfService() {
  return (
    <LegalPageShell title="Terms of Service">
      <p>
        These Terms of Service (“Terms”) govern use of the Maxim Mechanical platform (“Maxim”, “the platform”). By
        accessing or using Maxim, you agree to these Terms. If you do not agree, do not use the platform.
      </p>

      <LegalSection title="The service">
        <p>
          Maxim is an internal workplace application used for operations such as safety, forms, documents, and related
          company workflows. Maxim may integrate with Google services (including Google Drive and Google Calendar) so
          that company files and calendar features can be used inside the product. Google remains the storage provider
          for Drive content; Maxim provides the application experience and access controls configured by your
          organization.
        </p>
      </LegalSection>

      <LegalSection title="Eligibility and accounts">
        <p>
          You may use Maxim only if you are an authorized user (for example an employee or contractor) invited by your
          organization. You must keep login credentials confidential and use the platform only for legitimate work
          purposes. Administrators may suspend or remove access at any time.
        </p>
      </LegalSection>

      <LegalSection title="Acceptable use">
        <p>You agree not to:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Use Maxim for unlawful, harmful, or unauthorized purposes</li>
          <li>Attempt to access data or features you are not permitted to use</li>
          <li>Interfere with the security or availability of the platform</li>
          <li>Upload or share content you do not have the right to use</li>
          <li>Misuse Google integrations or share Google credentials inappropriately</li>
        </ul>
      </LegalSection>

      <LegalSection title="Organizational content">
        <p>
          Content created or stored through Maxim (including files in Google Drive that Maxim manages) belongs to your
          organization as determined by your employment or contractor relationship and company policies. Maxim does not
          claim ownership of your organization’s business content.
        </p>
      </LegalSection>

      <LegalSection title="Google services">
        <p>
          Use of Google Drive, Google Calendar, or other Google APIs is also subject to Google’s terms and policies.
          Your organization is responsible for configuring Google accounts, Shared Drives, and administrator approvals
          as needed. Maxim is not responsible for Google service outages or changes to Google’s APIs or policies.
        </p>
      </LegalSection>

      <LegalSection title="Disclaimer">
        <p>
          Maxim is provided on an “as is” and “as available” basis for internal business use. To the fullest extent
          permitted by law, we disclaim warranties of merchantability, fitness for a particular purpose, and
          non-infringement. We do not warrant that the platform will be uninterrupted or error-free.
        </p>
      </LegalSection>

      <LegalSection title="Limitation of liability">
        <p>
          To the fullest extent permitted by law, Maxim Mechanical Group and its operators will not be liable for
          indirect, incidental, special, consequential, or punitive damages, or for loss of data, profits, or business
          opportunities arising from use of the platform. Your organization’s agreements and policies may provide
          additional terms.
        </p>
      </LegalSection>

      <LegalSection title="Changes">
        <p>
          We may update these Terms from time to time. Continued use of Maxim after changes are posted constitutes
          acceptance of the updated Terms. Material changes may also be communicated through administrators.
        </p>
      </LegalSection>

      <LegalSection title="Contact">
        <p>
          Questions about these Terms can be directed to your organization administrator or Maxim Mechanical Group
          through your usual internal channels.
        </p>
      </LegalSection>
    </LegalPageShell>
  )
}
