/**
 * Default Maxim Mechanical project directory tree (from Project folder structure doc).
 * Seeded under a job's Drive project root when "Create project directory" is used.
 */
export type DriveFolderTemplateNode = {
    name: string
    children?: DriveFolderTemplateNode[]
}

export const PROJECT_DRIVE_FOLDER_TEMPLATE: DriveFolderTemplateNode[] = [
    {
        name: '01 Tender – RFP',
        children: [
            { name: '01 RFP Documents (Instructions to Bidders, specs, drawings)' },
            { name: '02 Addenda' },
            { name: '03 Bidder Questions & Answers' },
            { name: '04 Estimating – Working (takeoffs, pricing sheets)' },
            { name: '05 Supplier & Sub Quotes' },
            { name: '06 Bonding & Insurance' },
            { name: '07 Submitted Bid (final copy as sent)' },
        ],
    },
    {
        name: '02 Contract & Management',
        children: [
            { name: '01 Contract & Agreements' },
            { name: '02 Schedule (baseline + updates)' },
            { name: '03 Budget & Cost Tracking' },
            {
                name: '04 Progress Billing – Invoices',
                children: [
                    { name: 'Holdback' },
                    { name: 'stat decs' },
                    { name: 'Remittance slips' },
                ],
            },
            { name: '05 Purchase Orders' },
            { name: '06 Subcontracts' },
            { name: '07 Change Management (PCOs, quotes, approved COs)' },
            { name: '09 Insurance & Bonds (certificates, renewals, WSIB clearances)' },
        ],
    },
    {
        name: '03 Communication',
        children: [
            { name: '01 RFIs (log + responses)' },
            { name: '02 Meeting Minutes' },
            { name: '03 Transmittals' },
            { name: '04 Site Instructions / ASIs / CCNs' },
            { name: '05 Correspondence (key emails, letters, notices)' },
        ],
    },
    {
        name: '04 Design Documents',
        children: [
            { name: '01 IFC Drawings' },
            { name: '02 Specifications' },
            { name: '03 Revisions & Bulletins' },
            { name: '04 Coordination Drawings / BIM' },
        ],
    },
    {
        name: '05 Construction',
        children: [
            {
                name: '01 Submittals – Shop Drawings',
                children: [
                    { name: 'submitted' },
                    { name: 'reviewed & resubmitted' },
                    { name: 'approved' },
                ],
            },
            { name: '04 Daily Reports – Site Logs' },
            { name: '05 Site Photos' },
            { name: '06 Manpower & Labour Tracking' },
            { name: '07 Health & Safety (site plan, JHAs, toolbox talks, incidents)' },
            { name: '08 QA/QC (inspections, pressure tests, deficiency lists)' },
        ],
    },
    {
        name: '06 Commissioning',
        children: [
            { name: '01 Start-Up Sheets' },
            { name: '02 Testing/Adjusting/Balancing Reports' },
            { name: '03 Functional Testing' },
        ],
    },
    {
        name: '07 Closeout',
        children: [
            { name: '01 O&M Manuals' },
            { name: '02 As-Built Drawings' },
            { name: '03 Warranties' },
            { name: '04 Owner Training (sign-in sheets, materials)' },
            { name: '05 Final Deficiencies' },
            { name: '06 Substantial & Total Performance' },
            { name: '07 Lessons Learned' },
        ],
    },
]
