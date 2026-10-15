'use client'

import Select from '@/components/ui/Select'
import { actionErrorMessage } from '@/lib/action-error'

import { useState, useTransition, useEffect } from 'react'
import type { Profile, Invitation, Role, LoginTime } from '@/lib/types'
import { cn, getInitials, formatDateTime } from '@/lib/utils'
import { inviteUserAction, updateUserRoleAction, revokeInvitationAction, removeMemberAction } from './actions'
import { ShieldCheck, Trash2, UserRoundPlus, UserRound, LoaderCircle } from 'lucide-react'
import { TeamIcon, CompleteIcon } from '@/components/icons'

const ROLES: Role[] = ['admin', 'member', 'visitor']

const ROLE_COLORS: Record<Role, string> = {
  admin:   'bg-purple-100 text-purple-700',
  member:  'bg-blue-100 text-blue-700',
  visitor: 'bg-gray-100 text-gray-600',
}

function RoleSelect({
  profileId,
  currentRole,
}: {
  profileId: string
  currentRole: Role
}) {
  const [role, setRole] = useState<Role>(currentRole)
  const [isPending, startTransition] = useTransition()
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { setRole(currentRole) }, [currentRole])

  function change(newRole: Role) {
    setRole(newRole)
    setSaved(false)
    setError(null)
    startTransition(async () => {
      try {
        const result = await updateUserRoleAction(profileId, newRole)
        if (result.error) throw new Error(result.error)
        setSaved(true)
        setTimeout(() => setSaved(false), 1500)
      } catch (error) { setRole(currentRole); setError(actionErrorMessage(error, 'Could not save the role.')) }
    })
  }

  return (
    <div className="flex items-center gap-2 flex-wrap max-w-full">
      <Select
        aria-label="Member role"
        value={role}
        onChange={(e) => change(e.target.value as Role)}
        disabled={isPending}
        className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white text-gray-700 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:opacity-50"
      >
        {ROLES.map((r) => (
          <option key={r} value={r} className="capitalize">{r}</option>
        ))}
      </Select>
      {saved && <span role="status" className="text-green-600"><CompleteIcon className="w-4 h-4" aria-hidden="true" /><span className="sr-only">Role saved</span></span>}
      {error && <p role="alert" className="w-full max-w-xs text-xs text-red-600">{error}</p>}
    </div>
  )
}

export default function TeamClient({
  members,
  invitations,
  currentUserId,
  loginTimes,
}: {
  members: Profile[]
  invitations: Invitation[]
  currentUserId: string | null
  loginTimes: LoginTime[]
}) {
  const loginByEmail = new Map(loginTimes.map((l) => [l.email, l.last_sign_in_at]))
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [removeError, setRemoveError] = useState('')

  const [email, setEmail]       = useState('')
  const [role, setRole]         = useState<Role>('member')
  const [isPending, startTransition] = useTransition()
  const [inviteError, setInviteError] = useState('')
  const [inviteSuccess, setInviteSuccess] = useState('')

  function sendInvite() {
    if (!email.trim() || isPending) return
    setInviteError('')
    setInviteSuccess('')
    startTransition(async () => {
      try {
        const res = await inviteUserAction(email, role)
        if (res.error) throw new Error(res.error)
        setInviteSuccess(`Role pre-assigned for ${email.trim()}`)
        setEmail('')
      } catch (error) { setInviteError(actionErrorMessage(error, 'Could not pre-assign the role.')) }
    })
  }

  function removeMember(id: string) {
    if (confirmId !== id) { setConfirmId(id); setRemoveError(''); return }
    startTransition(async () => {
      try {
        const res = await removeMemberAction(id)
        if (res.error) throw new Error(res.error)
        setConfirmId(null)
      } catch (error) { setRemoveError(actionErrorMessage(error, 'Could not remove the member.')) }
    })
  }

  function revoke(id: string) {
    setRemoveError('')
    startTransition(async () => {
      try { const result = await revokeInvitationAction(id); if (result.error) throw new Error(result.error) }
      catch (error) { setRemoveError(actionErrorMessage(error, 'Could not remove the pre-assigned role.')) }
    })
  }

  return (
    <div className="space-y-8">
      {/* Pre-assign role form */}
      <div className="bg-white border border-gray-200 rounded-xl p-5">
        <h2 className="font-semibold text-gray-900 flex items-center gap-2 mb-4">
          <UserRoundPlus className="w-4 h-4 text-blue-500" aria-hidden="true" />
          Pre-assign a role
        </h2>
        <p className="text-sm text-gray-500 mb-4">
          Set a role for a @taqtics.co Google account before its first sign-in. The role applies when the person signs in; this does not send an email. Accounts without a pre-assigned role receive Visitor access.
        </p>
        <form onSubmit={event => { event.preventDefault(); sendInvite() }} className="flex items-center gap-3 flex-wrap">
          <input
            aria-label="Team member email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@taqtics.co"
            className="flex-1 min-w-0 px-3 py-2 border border-gray-300 rounded-xl text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <Select
            aria-label="Role to assign"
            value={role}
            onChange={(e) => setRole(e.target.value as Role)}
            className="px-3 py-2 border border-gray-300 rounded-xl text-sm bg-white text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {ROLES.map((r) => (
              <option key={r} value={r} className="capitalize">{r}</option>
            ))}
          </Select>
          <button
            type="submit"
            disabled={isPending || !email.trim()}
            className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white rounded-xl text-sm font-medium hover:bg-blue-700 transition-colors disabled:opacity-50"
          >
            {isPending ? <LoaderCircle className="w-4 h-4 animate-spin" aria-hidden="true" /> : <ShieldCheck className="w-4 h-4" aria-hidden="true" />}
            {isPending ? 'Saving…' : 'Set role'}
          </button>
        </form>
        {inviteError  && <p role="alert" className="text-sm text-red-600 mt-2">{inviteError}</p>}
        {inviteSuccess && <p className="text-sm text-green-600 mt-2 flex items-center gap-2" role="status"><CompleteIcon className="w-4 h-4" aria-hidden="true" />{inviteSuccess}</p>}
      </div>

      {/* Pending invites */}
      {invitations.length > 0 && (
        <div>
          <h2 className="font-semibold text-gray-900 mb-3 flex items-center gap-2"><ShieldCheck className="w-4 h-4 text-gray-500" aria-hidden="true" />Pre-assigned roles <span className="text-gray-400 font-normal text-sm">(not yet signed in)</span></h2>
          <div className="bg-white border border-gray-200 rounded-xl divide-y divide-gray-100 overflow-hidden">
            {invitations.map((inv) => (
              <div key={inv.id} className="flex items-center gap-3 px-4 py-3 flex-wrap">
                <div className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center flex-shrink-0">
                  <UserRound className="w-4 h-4 text-gray-400" aria-hidden="true" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900 break-words">{inv.email}</p>
                  <p className="text-xs text-gray-400">Not signed in yet</p>
                </div>
                <span className={cn('text-xs font-medium px-2 py-0.5 rounded-full capitalize', ROLE_COLORS[inv.role])}>
                  {inv.role}
                </span>
                <button
                  onClick={() => revoke(inv.id)}
                  disabled={isPending}
                  className="text-gray-400 hover:text-red-500 transition-colors"
                  title="Remove pre-assigned role"
                  aria-label={`Remove pre-assigned role for ${inv.email}`}
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Members list */}
      <div>
        <h2 className="font-semibold text-gray-900 mb-3 flex items-center gap-2">
          <TeamIcon className="w-4 h-4 text-gray-500" aria-hidden="true" />Members <span className="text-gray-400 font-normal text-sm">({members.length})</span>
        </h2>
        {removeError && <p role="alert" className="text-sm text-red-600 mb-2">{removeError}</p>}
        <div className="bg-white border border-gray-200 rounded-xl divide-y divide-gray-100 overflow-hidden">
          {members.map((m) => (
            <div key={m.id} className="flex items-center gap-3 px-4 py-3.5 flex-wrap">
              <div className="w-9 h-9 rounded-full bg-blue-100 flex items-center justify-center text-blue-700 text-xs font-semibold flex-shrink-0">
                {getInitials(m.full_name ?? m.email)}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-900">{m.full_name ?? '—'}</p>
                <p className="text-xs text-gray-400 break-words">{m.email}</p>
                {loginTimes.length > 0 && (
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    Last seen: {loginByEmail.get(m.email) ? formatDateTime(loginByEmail.get(m.email)!) : 'Never'}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-3 w-full sm:w-auto sm:max-w-[50%] pl-12 sm:pl-0">
                <ShieldCheck className="w-4 h-4 text-gray-400" aria-hidden="true" />
                <RoleSelect profileId={m.id} currentRole={m.role} />
                {m.id !== currentUserId && (
                  <button
                    onClick={() => removeMember(m.id)}
                    disabled={isPending}
                    title={confirmId === m.id ? 'Click again to confirm removal' : 'Remove member'}
                    aria-label={`${confirmId === m.id ? 'Confirm removal of' : 'Remove'} ${m.full_name ?? m.email}`}
                    className={cn(
                      'flex items-center gap-1 text-xs rounded-lg px-2 py-1.5 transition-colors',
                      confirmId === m.id
                        ? 'bg-red-600 text-white'
                        : 'text-gray-400 hover:text-red-600 hover:bg-red-50',
                    )}
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                    {confirmId === m.id && 'Confirm'}
                  </button>
                )}
                {confirmId === m.id && <button disabled={isPending} onClick={() => { setConfirmId(null); setRemoveError('') }} className="text-xs text-gray-500 px-2 py-1.5">Cancel</button>}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Role legend */}
      <div className="bg-gray-50 rounded-xl p-4 text-sm text-gray-600 space-y-1.5">
        <p className="font-semibold text-gray-900 text-xs uppercase tracking-wide mb-2 flex items-center gap-2"><ShieldCheck className="w-4 h-4" aria-hidden="true" />Role permissions</p>
        <p><span className={cn('inline font-medium text-xs px-1.5 py-0.5 rounded-full mr-2', ROLE_COLORS.admin)}>Admin</span>Full access · manage team, use case library, all clients</p>
        <p><span className={cn('inline font-medium text-xs px-1.5 py-0.5 rounded-full mr-2', ROLE_COLORS.member)}>Member</span>Create & edit their own clients · view all clients</p>
        <p><span className={cn('inline font-medium text-xs px-1.5 py-0.5 rounded-full mr-2', ROLE_COLORS.visitor)}>Visitor</span>Read-only access to all clients · no editing</p>
        <p className="text-xs text-gray-400 pt-1">Removing a member revokes their access and deletes their personal notes, planner tasks and notifications. Clients they owned stay, unassigned.</p>
      </div>
    </div>
  )
}
