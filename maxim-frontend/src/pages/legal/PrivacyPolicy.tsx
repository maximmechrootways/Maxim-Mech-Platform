import { LegalPageShell, LegalSection } from './LegalPageShell'

export function PrivacyPolicy() {
  return (
    <LegalPageShell title="Privacy Policy">
      <p>
        This Privacy Policy describes how the Maxim Mechanical platform (“Maxim”, “we”, “us”) handles information when
        authorized users access the application, including when Maxim connects to Google services such as Google Drive
        and Google Calendar.
      </p>

      <LegalSection title="Who this applies to">
        <p>
          Maxim is an internal workplace platform for Maxim Mechanical Group and other authorized users (employees,
          contractors, and administrators). It is not a consumer product offered to the general public.
        </p>
      </LegalSection>

      <LegalSection title="Information we process">
        <p>Depending on how you use Maxim, we may process:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Account details such as name, email address, and role</li>
          <li>Workplace content you create or upload in Maxim (forms, documents, safety records, and similar data)</li>
          <li>
            Google account information when an administrator connects Google (for example account email used for Drive
            or Calendar)
          </li>
          <li>
            Files and folders stored in Google Drive that Maxim creates or opens on behalf of the organization through
            the connected Google account
          </li>
          <li>Technical logs needed to operate and secure the service</li>
        </ul>
      </LegalSection>

      <LegalSection title="How we use Google user data">
        <p>
          When Google Drive or Google Calendar is connected, Maxim uses Google APIs only to provide product features
          requested by administrators and users—for example storing company files in Drive, listing and opening those
          files in Maxim, and calendar-related features where enabled.
        </p>
        <p>
          We do not sell Google user data. We do not use Google user data for advertising. Access to files in Maxim is
          controlled by Maxim’s own permissions (roles and sharing settings), in addition to Google account access used
          for storage.
        </p>
      </LegalSection>

      <LegalSection title="Sharing">
        <p>
          Workplace data may be visible to other authorized Maxim users according to roles and sharing settings.
          Service providers that host or operate the platform (for example hosting and email delivery) may process data
          only to provide those services. We may disclose information if required by law or to protect the organization
          and its users.
        </p>
      </LegalSection>

      <LegalSection title="Retention">
        <p>
          We retain account and workplace data for as long as needed to operate the platform and meet business and legal
          requirements. Google Drive files remain in the connected Google account or Shared Drive according to your
          organization’s Google settings. Administrators can disconnect Google from Maxim; users can also revoke Maxim’s
          access in their Google Account permissions.
        </p>
      </LegalSection>

      <LegalSection title="Security">
        <p>
          We use administrative, technical, and organizational measures appropriate for an internal business
          application. No method of transmission or storage is completely secure.
        </p>
      </LegalSection>

      <LegalSection title="Your choices">
        <p>
          Contact your Maxim administrator for access, correction, or deletion requests related to your account or
          workplace records. To stop Google Drive or Calendar access, an Owner or HR user can disconnect Google in
          Maxim, or you can remove Maxim’s access from your Google Account.
        </p>
      </LegalSection>

      <LegalSection title="Contact">
        <p>
          For privacy questions about Maxim, contact your organization administrator or Maxim Mechanical Group through
          your usual internal channels.
        </p>
      </LegalSection>
    </LegalPageShell>
  )
}
