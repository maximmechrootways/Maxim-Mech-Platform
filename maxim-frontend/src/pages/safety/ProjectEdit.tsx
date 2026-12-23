import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Card, CardDescription, CardHeader } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { addSupervisor, fetchJobDetail, fetchSiteDetail, fetchSupervisors, removeSupervisor, updateJob } from '@/api/jobs'

type ProgressStatus = 'on-hold' | 'active' | 'completed' | 'inactive'

interface EditForm {
  title: string
  status: ProgressStatus
  gate: string
  address: string
  meetingPoint: string
  nearestHospital: string
  firstAiderName: string
  firstAiderPhone: string
  emergencyContact: string
  supervisorIds: string[]
}

const EMPTY_FORM: EditForm = {
  title: '',
  status: 'on-hold',
  gate: '',
  address: '',
  meetingPoint: '',
  nearestHospital: '',
  firstAiderName: '',
  firstAiderPhone: '',
  emergencyContact: '',
  supervisorIds: [],
}

const inputClass =
  'w-full min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-white'
const labelClass = 'block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1.5'

export function ProjectEdit() {
  const { siteId, jobId } = useParams()
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [siteName, setSiteName] = useState('')
  const [form, setForm] = useState<EditForm>(EMPTY_FORM)
  const [initialSupervisorIds, setInitialSupervisorIds] = useState<string[]>([])
  const [supervisors, setSupervisors] = useState<Array<{ id: string; name: string }>>([])

  const dashboardHref = `/sites/${siteId}/projects/${jobId}`

  useEffect(() => {
    fetchSupervisors()
      .then((list: any) => setSupervisors(Array.isArray(list) ? list : []))
      .catch(() => setSupervisors([]))
  }, [])

  useEffect(() => {
    if (!siteId || !jobId) return
    let cancelled = false
    setLoading(true)
    setError(null)
    Promise.all([fetchSiteDetail(siteId), fetchJobDetail(jobId)])
      .then(([site, job]) => {
        if (cancelled) return
        const supervisorIds = [
          ...new Set([
            ...((job?.assignedSupervisorIds ?? []) as string[]),
            ...((site?.siteSupervisors ?? []) as Array<{ userId: string }>).map((s) => s.userId),
          ]),
        ]
        setSiteName(site?.name ?? '')
        setInitialSupervisorIds(supervisorIds)
        setForm({
          title: job?.title ?? '',
          status: (job?.status as ProgressStatus | undefined) ?? 'on-hold',
          gate: job?.gate ?? '',
          address: job?.address ?? '',
          meetingPoint: job?.meetingPoint ?? '',
          nearestHospital: job?.nearestHospital ?? '',
          firstAiderName: job?.firstAiderName ?? '',
          firstAiderPhone: job?.firstAiderPhone ?? '',
          emergencyContact: job?.emergencyContact ?? '',
          supervisorIds,
        })
      })
      .catch((err: any) => {
        if (cancelled) return
        setError(err?.response?.data?.error ?? err?.response?.data?.message ?? 'Failed to load project')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [siteId, jobId])

  const setField = <K extends keyof EditForm>(key: K, value: EditForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }))

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!jobId || !form.title.trim()) return
    setSaving(true)
    setError(null)
    try {
      await updateJob(jobId, {
        title: form.title.trim(),
        status: form.status,
        gate: form.gate.trim(),
        address: form.address.trim(),
        meetingPoint: form.meetingPoint.trim(),
        nearestHospital: form.nearestHospital.trim(),
        firstAiderName: form.firstAiderName.trim(),
        firstAiderPhone: form.firstAiderPhone.trim(),
        emergencyContact: form.emergencyContact.trim(),
      })

      const next = [...new Set(form.supervisorIds)]
      for (const id of initialSupervisorIds.filter((id) => !next.includes(id))) {
        await removeSupervisor(jobId, id)
      }
      for (const id of next.filter((id) => !initialSupervisorIds.includes(id))) {
        await addSupervisor(jobId, id)
      }

      navigate(dashboardHref)
    } catch (err: any) {
      setError(err?.response?.data?.error ?? err?.response?.data?.message ?? 'Failed to save project')
    } finally {
      setSaving(false)
    }
  }

  if (!siteId || !jobId) {
    return (
      <div className="space-y-4 animate-fade-in">
        <p className="text-neutral-500 dark:text-neutral-400">Missing project.</p>
        <Link to="/sites" className="text-brand-600 dark:text-brand-400 hover:underline">Back to Job Management</Link>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="space-y-4 animate-fade-in">
        <p className="text-neutral-500 dark:text-neutral-400">Loading…</p>
      </div>
    )
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <Link to={dashboardHref} className="inline-flex items-center gap-1 text-sm text-brand-600 dark:text-brand-400 hover:underline">
        ← Back to project
      </Link>
      <div>
        <h1 className="font-display font-bold text-display-xl text-neutral-900 dark:text-white tracking-tight">Edit Project</h1>
        <p className="text-neutral-500 dark:text-neutral-400 mt-1">
          Client: <span className="font-medium text-neutral-700 dark:text-neutral-300">{siteName || '—'}</span>
          {' '}· Changes here apply to this project only.
        </p>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 px-4 py-2 text-sm text-red-800 dark:text-red-200">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card padding="lg">
          <CardHeader>Project Details</CardHeader>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelClass}>Project *</label>
              <input value={form.title} onChange={(e) => setField('title', e.target.value)} placeholder="Project title" className={inputClass} aria-label="Project title" required />
            </div>
            <div>
              <label className={labelClass}>Progress</label>
              <select value={form.status} onChange={(e) => setField('status', e.target.value as ProgressStatus)} className={inputClass} aria-label="Project progress">
                <option value="on-hold">Not started</option>
                <option value="active">In progress</option>
                <option value="completed">Complete</option>
                <option value="inactive">Inactive (archive)</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass}>Site address</label>
              <input value={form.address} onChange={(e) => setField('address', e.target.value)} placeholder="Address of this project's location" className={inputClass} aria-label="Site address" />
            </div>
            <div>
              <label className={labelClass}>Gate</label>
              <input value={form.gate} onChange={(e) => setField('gate', e.target.value)} placeholder="e.g. Gate A, East Gate" className={inputClass} aria-label="Gate" />
            </div>
          </div>
        </Card>

        <Card padding="lg">
          <CardHeader>Health &amp; Safety</CardHeader>
          <CardDescription>Emergency details for this project's location.</CardDescription>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelClass}>Meeting point</label>
              <input value={form.meetingPoint} onChange={(e) => setField('meetingPoint', e.target.value)} placeholder="e.g. Front parking lot" className={inputClass} aria-label="Meeting point" />
            </div>
            <div>
              <label className={labelClass}>Nearest hospital</label>
              <input value={form.nearestHospital} onChange={(e) => setField('nearestHospital', e.target.value)} placeholder="Name or address" className={inputClass} aria-label="Nearest hospital" />
            </div>
            <div>
              <label className={labelClass}>First aider name</label>
              <input value={form.firstAiderName} onChange={(e) => setField('firstAiderName', e.target.value)} className={inputClass} aria-label="First aider name" />
            </div>
            <div>
              <label className={labelClass}>First aider phone</label>
              <input value={form.firstAiderPhone} onChange={(e) => setField('firstAiderPhone', e.target.value)} className={inputClass} aria-label="First aider phone" />
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass}>Emergency contact</label>
              <input value={form.emergencyContact} onChange={(e) => setField('emergencyContact', e.target.value)} placeholder="Name and phone" className={inputClass} aria-label="Emergency contact" />
            </div>
          </div>
        </Card>

        <Card padding="lg">
          <CardHeader>Supervisors</CardHeader>
          <CardDescription>Select one or more supervisors for this project.</CardDescription>
          <ul className="mt-4 max-h-60 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-neutral-800/50 p-2 space-y-1">
            {supervisors.map((s) => (
              <li key={s.id} className="flex items-center gap-2 py-1.5 px-2 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-700/50">
                <input
                  type="checkbox"
                  id={`edit-project-sup-${s.id}`}
                  checked={form.supervisorIds.includes(s.id)}
                  onChange={(e) =>
                    setField(
                      'supervisorIds',
                      e.target.checked ? [...form.supervisorIds, s.id] : form.supervisorIds.filter((id) => id !== s.id)
                    )
                  }
                  className="rounded border-neutral-300 dark:border-neutral-600 text-brand-600"
                />
                <label htmlFor={`edit-project-sup-${s.id}`} className="text-sm cursor-pointer flex-1">{s.name}</label>
              </li>
            ))}
          </ul>
        </Card>

        <div className="flex gap-2">
          <Button type="submit" disabled={saving || !form.title.trim()}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
          <Button type="button" variant="ghost" onClick={() => navigate(dashboardHref)} disabled={saving}>
            Cancel
          </Button>
        </div>
      </form>
    </div>
  )
}
