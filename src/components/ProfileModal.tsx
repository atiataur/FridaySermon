import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useProfiles } from '../context/ProfileContext';
import {
  PROFILE_COLORS,
  type ListenerProfile,
  type ProfileColor,
  type ProfileRole,
} from '../types/sermonProfile';
import { AppIcon } from './ui';

export interface ProfileModalProps {
  open: boolean;
  initialView?: 'list' | 'create';
  onClose: () => void;
}

const COLOR_LABELS: Record<ProfileColor, string> = {
  gold: 'Gold',
  sage: 'Sage',
  navy: 'Navy',
  plum: 'Plum',
  teal: 'Teal',
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
}

function summarizeProfile(profile: ListenerProfile): string {
  const listened = Object.keys(profile.data.listenHistoryByDate).length;
  const resumed = Object.keys(profile.data.progressByDate).length;
  const saved = profile.data.bookmarks.length;
  const quizzes = Object.keys(profile.data.quizHistory).length;
  const parts: string[] = [];
  if (listened > 0) parts.push(`${listened} listened`);
  if (resumed > 0) parts.push(`${resumed} in progress`);
  if (saved > 0) parts.push(`${saved} saved`);
  if (quizzes > 0) parts.push(`${quizzes} quiz${quizzes === 1 ? '' : 'zes'}`);
  return parts.length > 0 ? parts.join(' · ') : 'No listening activity yet';
}

export function ProfileModal({ open, initialView = 'list', onClose }: ProfileModalProps) {
  const {
    profiles,
    activeProfile,
    isDefaultGuestOnly,
    selectProfile,
    createProfile,
    updateProfileMeta,
    deleteProfile,
    exportProfilesJson,
    importProfilesJson,
  } = useProfiles();

  const [showCreate, setShowCreate] = useState<boolean>(initialView === 'create');
  const [newName, setNewName] = useState<string>('');
  const [newRole, setNewRole] = useState<ProfileRole>('adult');
  const [newColor, setNewColor] = useState<ProfileColor>('gold');
  const [keepGuestProgress, setKeepGuestProgress] = useState<boolean>(true);
  const [createError, setCreateError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState<string>('');
  const [editRole, setEditRole] = useState<ProfileRole>('adult');
  const [editColor, setEditColor] = useState<ProfileColor>('gold');

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [backupFeedback, setBackupFeedback] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);

  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setShowCreate(initialView === 'create');
    setEditingId(null);
    setConfirmDeleteId(null);
    setCreateError(null);
    setBackupFeedback(null);
    setKeepGuestProgress(true);
    // Pick a distinct default swatch for new profiles
    const used = new Set(profiles.map((p) => p.color));
    const nextColor = PROFILE_COLORS.find((c) => !used.has(c)) ?? 'sage';
    setNewColor(nextColor);
  }, [open, initialView]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  useEffect(() => {
    if (open && showCreate) {
      window.setTimeout(() => nameInputRef.current?.focus(), 20);
    }
  }, [open, showCreate]);

  if (!open) return null;

  const handleCreateSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setCreateError('Please enter a profile name.');
      nameInputRef.current?.focus();
      return;
    }
    createProfile({
      name: trimmed,
      role: newRole,
      color: newColor,
      promoteGuestProgress: isDefaultGuestOnly && keepGuestProgress,
    });
    setNewName('');
    setNewRole('adult');
    setCreateError(null);
    setShowCreate(false);
    onClose();
  };

  const startEdit = (profile: ListenerProfile) => {
    setEditingId(profile.id);
    setEditName(profile.name);
    setEditRole(profile.role);
    setEditColor(profile.color);
    setConfirmDeleteId(null);
  };

  const handleEditSubmit = (e: FormEvent, id: string) => {
    e.preventDefault();
    const trimmed = editName.trim();
    if (!trimmed) return;
    updateProfileMeta(id, {
      name: trimmed,
      role: editRole,
      color: editColor,
    });
    setEditingId(null);
  };

  const handleExport = () => {
    try {
      const json = exportProfilesJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `friday-sermon-profiles-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setBackupFeedback({
        kind: 'ok',
        text: 'Backup downloaded. Keep it safe to restore on another device.',
      });
    } catch {
      setBackupFeedback({
        kind: 'error',
        text: 'Could not download backup on this browser.',
      });
    }
  };

  const handleImportChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = importProfilesJson(text);
      if (res.ok) {
        setBackupFeedback({
          kind: 'ok',
          text: `Imported ${res.count} profile${res.count === 1 ? '' : 's'} with resume points & bookmarks.`,
        });
      } else {
        setBackupFeedback({ kind: 'error', text: res.error });
      }
    } catch {
      setBackupFeedback({ kind: 'error', text: 'Could not read that file.' });
    }
  };

  return (
    <div
      className="fs-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="fs-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fs-profile-modal-title"
      >
        <div className="fs-modal-head">
          <div className="fs-modal-head-copy">
            <span className="fs-kicker">Listener Profiles</span>
            <h2 id="fs-profile-modal-title" className="fs-modal-title">
              Who’s Listening?
            </h2>
            <p className="fs-modal-sub">
              Keep separate resume points, saved sermons, and quiz scores for adults and children.
            </p>
          </div>
          <button
            type="button"
            className="fs-icon-circle-btn"
            aria-label="Close profiles dialog"
            onClick={onClose}
          >
            <AppIcon name="close" size={17} />
          </button>
        </div>

        <div className="fs-modal-body">
          <ul className="fs-profile-list" role="list">
            {profiles.map((profile) => {
              const isActive = profile.id === activeProfile.id;
              const isEditing = editingId === profile.id;
              const isConfirmingDelete = confirmDeleteId === profile.id;

              if (isEditing) {
                return (
                  <li key={profile.id} className="fs-profile-item fs-profile-item--editing">
                    <form
                      className="fs-profile-edit-form"
                      onSubmit={(e) => handleEditSubmit(e, profile.id)}
                    >
                      <input
                        type="text"
                        className="fs-profile-input"
                        value={editName}
                        maxLength={40}
                        aria-label="Profile name"
                        onChange={(e) => setEditName(e.target.value)}
                      />
                      <div className="fs-profile-form-row">
                        <div className="fs-segmented" role="group" aria-label="Profile type">
                          <button
                            type="button"
                            className={`fs-seg-btn${editRole === 'adult' ? ' fs-seg-btn--active' : ''}`}
                            aria-pressed={editRole === 'adult'}
                            onClick={() => setEditRole('adult')}
                          >
                            Adult
                          </button>
                          <button
                            type="button"
                            className={`fs-seg-btn${editRole === 'child' ? ' fs-seg-btn--active' : ''}`}
                            aria-pressed={editRole === 'child'}
                            onClick={() => setEditRole('child')}
                          >
                            Child
                          </button>
                        </div>
                        <div className="fs-color-swatches" role="group" aria-label="Avatar colour">
                          {PROFILE_COLORS.map((color) => (
                            <button
                              key={color}
                              type="button"
                              aria-label={COLOR_LABELS[color]}
                              aria-pressed={editColor === color}
                              className={`fs-swatch fs-avatar--${color}${editColor === color ? ' fs-swatch--active' : ''}`}
                              onClick={() => setEditColor(color)}
                            />
                          ))}
                        </div>
                      </div>
                      <div className="fs-profile-edit-actions">
                        <button type="submit" className="btn btn-primary fs-btn-sm">
                          Save
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary fs-btn-sm"
                          onClick={() => setEditingId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  </li>
                );
              }

              return (
                <li
                  key={profile.id}
                  className={`fs-profile-item${isActive ? ' fs-profile-item--active' : ''}`}
                >
                  <button
                    type="button"
                    className="fs-profile-select-btn"
                    onClick={() => {
                      selectProfile(profile.id);
                      onClose();
                    }}
                    aria-current={isActive ? 'true' : undefined}
                  >
                    <span
                      className={`fs-avatar-circle fs-avatar--${profile.color}`}
                      aria-hidden="true"
                    >
                      {getInitials(profile.name)}
                    </span>
                    <span className="fs-profile-info">
                      <span className="fs-profile-name-row">
                        <span className="fs-profile-name">{profile.name}</span>
                        <span
                          className={`fs-mini-badge${profile.role === 'child' ? ' fs-mini-badge--sage' : ''}`}
                        >
                          <span className="fs-pill-text">
                            {profile.role === 'child' ? 'Child' : 'Adult'}
                          </span>
                        </span>
                        {isActive && (
                          <span className="fs-profile-active-label">Active</span>
                        )}
                      </span>
                      <span className="fs-profile-stats">{summarizeProfile(profile)}</span>
                    </span>
                  </button>

                  <div className="fs-profile-item-actions">
                    <button
                      type="button"
                      className="fs-icon-only-btn"
                      aria-label={`Edit ${profile.name}`}
                      title={`Edit ${profile.name}`}
                      onClick={() => startEdit(profile)}
                    >
                      <AppIcon name="edit" size={15} />
                    </button>
                    {profiles.length > 1 &&
                      (isConfirmingDelete ? (
                        <button
                          type="button"
                          className="fs-confirm-delete-btn"
                          onClick={() => {
                            deleteProfile(profile.id);
                            setConfirmDeleteId(null);
                          }}
                        >
                          Remove
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="fs-icon-only-btn"
                          aria-label={`Remove ${profile.name}`}
                          title={`Remove ${profile.name}`}
                          onClick={() => setConfirmDeleteId(profile.id)}
                        >
                          <AppIcon name="trash" size={15} />
                        </button>
                      ))}
                  </div>
                </li>
              );
            })}
          </ul>

          {showCreate ? (
            <form className="fs-profile-form" onSubmit={handleCreateSubmit}>
              <div className="fs-profile-form-head">
                <h3 className="fs-sub-heading">Create Profile</h3>
                <button
                  type="button"
                  className="fs-text-link fs-text-link-btn"
                  onClick={() => {
                    setShowCreate(false);
                    setCreateError(null);
                  }}
                >
                  Cancel
                </button>
              </div>

              <label className="fs-field-label">
                <span>Name</span>
                <input
                  ref={nameInputRef}
                  type="text"
                  className="fs-profile-input"
                  placeholder="e.g. Aisha, Dad, or Kids Corner"
                  value={newName}
                  maxLength={40}
                  onChange={(e) => {
                    setNewName(e.target.value);
                    if (createError) setCreateError(null);
                  }}
                />
              </label>

              {createError && (
                <p className="fs-field-error" role="alert">
                  {createError}
                </p>
              )}

              <div className="fs-profile-form-row">
                <div className="fs-segmented" role="group" aria-label="Profile type">
                  <button
                    type="button"
                    className={`fs-seg-btn${newRole === 'adult' ? ' fs-seg-btn--active' : ''}`}
                    aria-pressed={newRole === 'adult'}
                    onClick={() => setNewRole('adult')}
                  >
                    Adult
                  </button>
                  <button
                    type="button"
                    className={`fs-seg-btn${newRole === 'child' ? ' fs-seg-btn--active' : ''}`}
                    aria-pressed={newRole === 'child'}
                    onClick={() => setNewRole('child')}
                  >
                    Child
                  </button>
                </div>

                <div className="fs-color-swatches" role="group" aria-label="Avatar colour">
                  {PROFILE_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      aria-label={COLOR_LABELS[color]}
                      aria-pressed={newColor === color}
                      className={`fs-swatch fs-avatar--${color}${newColor === color ? ' fs-swatch--active' : ''}`}
                      onClick={() => setNewColor(color)}
                    />
                  ))}
                </div>
              </div>

              {isDefaultGuestOnly && (
                <label className="fs-checkbox-label">
                  <input
                    type="checkbox"
                    checked={keepGuestProgress}
                    onChange={(e) => setKeepGuestProgress(e.target.checked)}
                  />
                  <span>Keep current Guest resume points, listens &amp; bookmarks</span>
                </label>
              )}

              <div className="fs-profile-edit-actions">
                <button type="submit" className="btn btn-primary">
                  <AppIcon name="plus" size={15} />
                  <span>{isDefaultGuestOnly && keepGuestProgress ? 'Save Profile' : 'Add Profile'}</span>
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              className="btn btn-secondary fs-add-profile-btn"
              onClick={() => setShowCreate(true)}
            >
              <AppIcon name="plus" size={15} />
              <span>Add Profile</span>
            </button>
          )}

          <div className="fs-profile-backup">
            <div className="fs-profile-backup-copy">
              <strong className="fs-profile-backup-title">Backup &amp; Transfer</strong>
              <p>
                Saved privately on this device. Export a backup anytime to move resume points and saved sermons to another device.
              </p>
            </div>
            <div className="fs-profile-backup-actions">
              <button type="button" className="btn btn-secondary fs-btn-sm" onClick={handleExport}>
                <AppIcon name="download" size={14} />
                <span>Export Backup</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary fs-btn-sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <AppIcon name="upload" size={14} />
                <span>Import Backup</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                hidden
                onChange={(e) => void handleImportChange(e)}
              />
            </div>
            {backupFeedback && (
              <p
                className={`fs-backup-feedback${backupFeedback.kind === 'error' ? ' fs-backup-feedback--error' : ''}`}
                role="status"
              >
                {backupFeedback.text}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default ProfileModal;
