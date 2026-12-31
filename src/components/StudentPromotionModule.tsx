import { useState, useEffect, useMemo, useCallback } from 'react';
import { useSWRConfig } from 'swr';
import { supabase, fetchAll } from '../lib/supabase';
import { calculateStudentNetFee } from '../lib/fees';
import { useClasses } from '../hooks/useClasses';
import { useFlashMessage } from '../hooks/useFlashMessage';
import { Button } from './ui/Button';
import {
  GraduationCap, AlertCircle, AlertTriangle, CheckCircle,
  ArrowRight, Users, Search, Loader2, Info
} from 'lucide-react';
import './managers.css';

interface PromotionStudent {
  id: string;
  first_name: string;
  last_name: string;
  monthly_fee: number | null;
  current_monthly_fee: number | null;
  discount_type: string | null;
  discount_value: number | null;
}

interface StudentPromotionProps {
  schoolId: string;
}

const formatDiscount = (type: string | null, value: number | null): string => {
  const num = Number(value) || 0;
  if (!type || num <= 0) return '—';
  return type === 'percentage' ? `${num}%` : `Rs ${num.toLocaleString()}`;
};

const StudentPromotion = ({ schoolId }: StudentPromotionProps) => {
  const { mutate: globalMutate } = useSWRConfig();
  const { flash, showFlash } = useFlashMessage(5000);

  const [students, setStudents] = useState<PromotionStudent[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [classCounts, setClassCounts] = useState<Record<string, number>>({});

  const [sourceClassId, setSourceClassId] = useState('');
  const [targetClassId, setTargetClassId] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [searchTerm, setSearchTerm] = useState('');

  const [promoting, setPromoting] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const { classes: allClasses, loading: loadingClasses } = useClasses(schoolId);
  const classes = useMemo(() => allClasses.filter(c => c.active), [allClasses]);

  const loadClassCounts = useCallback(async () => {
    const { data, error } = await supabase
      .from('class_student_counts')
      .select('class_id, active_students')
      .eq('school_id', schoolId);
    if (!error && data) {
      const map: Record<string, number> = {};
      for (const row of data as { class_id: string; active_students: number }[]) {
        map[row.class_id] = Number(row.active_students) || 0;
      }
      setClassCounts(map);
    }
  }, [schoolId]);

  useEffect(() => {
    loadClassCounts();
  }, [loadClassCounts]);

  useEffect(() => {
    if (!sourceClassId) {
      setStudents([]);
      setSelectedIds(new Set());
      return;
    }

    let cancelled = false;
    const loadStudents = async () => {
      setLoadingStudents(true);
      try {
        const { data: stdData, error: stdErr } = await fetchAll<PromotionStudent>((from, to) =>
          supabase
            .from('students')
            .select('id, first_name, last_name, monthly_fee, current_monthly_fee, discount_type, discount_value')
            .eq('school_id', schoolId)
            .eq('current_class_id', sourceClassId)
            .eq('active', true)
            .order('first_name')
            .order('id')
            .range(from, to)
        );
        if (stdErr) throw new Error(stdErr.message);
        if (cancelled) return;

        setStudents(stdData);
        setSelectedIds(new Set(stdData.map(s => s.id)));
      } catch (err: unknown) {
        if (!cancelled) showFlash('Error loading students: ' + (err instanceof Error ? err.message : String(err)));
      } finally {
        if (!cancelled) setLoadingStudents(false);
      }
    };
    loadStudents();
    return () => { cancelled = true; };
  }, [sourceClassId, schoolId, showFlash]);

  const sourceClass = useMemo(() => classes.find(c => c.id === sourceClassId) || null, [classes, sourceClassId]);
  const targetClass = useMemo(() => classes.find(c => c.id === targetClassId) || null, [classes, targetClassId]);
  const targetOccupiedCount = targetClassId ? (classCounts[targetClassId] || 0) : 0;

  const filteredStudents = useMemo(() => {
    if (!searchTerm.trim()) return students;
    const q = searchTerm.toLowerCase();
    return students.filter(s => `${s.first_name} ${s.last_name}`.toLowerCase().includes(q));
  }, [students, searchTerm]);

  const feeSummary = useMemo(() => {
    let currentTotal = 0;
    let newTotal = 0;
    for (const s of students) {
      if (!selectedIds.has(s.id)) continue;
      const cur = Number(s.current_monthly_fee) || 0;
      currentTotal += cur;
      newTotal += targetClass
        ? calculateStudentNetFee(targetClass.monthly_fee, s.discount_type, s.discount_value)
        : cur;
    }
    return { currentTotal, newTotal, delta: newTotal - currentTotal };
  }, [students, selectedIds, targetClass]);

  const handleSourceChange = (nextSourceId: string) => {
    setSourceClassId(nextSourceId);
    setTargetClassId('');
    setSearchTerm('');
  };

  const toggleStudent = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allVisibleSelected =
    filteredStudents.length > 0 && filteredStudents.every(s => selectedIds.has(s.id));

  const toggleVisible = () => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        filteredStudents.forEach(s => next.delete(s.id));
      } else {
        filteredStudents.forEach(s => next.add(s.id));
      }
      return next;
    });
  };

  const handlePromote = async () => {
    if (selectedIds.size === 0 || !targetClassId || !sourceClassId || sourceClassId === targetClassId) return;

    setPromoting(true);
    try {
      const { error } = await supabase
        .from('students')
        .update({ current_class_id: targetClassId })
        .eq('school_id', schoolId)
        .eq('current_class_id', sourceClassId)
        .in('id', Array.from(selectedIds));

      if (error) throw error;

      showFlash(`Successfully promoted ${selectedIds.size} student${selectedIds.size === 1 ? '' : 's'} from ${sourceClass?.name} to ${targetClass?.name}.`);
      globalMutate(key => Array.isArray(key) && key[1] === schoolId && (key[0] === 'school-data' || key[0] === 'ledger-parents' || key[0] === 'fee-stats'));

      setSourceClassId('');
      setTargetClassId('');
      setSearchTerm('');
      setStudents([]);
      setSelectedIds(new Set());
      setShowConfirm(false);
      loadClassCounts();
    } catch (err: unknown) {
      showFlash('Promotion failed: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setPromoting(false);
    }
  };

  if (loadingClasses) {
    return (
      <div className="manager-loading">
        <div className="spinner" />
        <span>Loading classes…</span>
      </div>
    );
  }

  const isErrorFlash = flash?.startsWith('Error') || flash?.startsWith('Promotion failed');

  return (
    <div className="manager">
      <div className="manager-toolbar">
        <div className="manager-title">
          <GraduationCap size={24} />
          <div>
            <h3>Student Promotion</h3>
            <p>Move students to their next class; fees update to new class fee minus discount</p>
          </div>
        </div>
      </div>

      {flash && (
        <div className={`flash ${isErrorFlash ? 'error' : 'success'}`}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            {isErrorFlash ? <AlertCircle size={16} /> : <CheckCircle size={16} />}
            <span>{flash}</span>
          </div>
        </div>
      )}

      {/* Subtle guidance bar matching dark surface tokens */}
      <div className="card" style={{ padding: '0.875rem 1.125rem', display: 'flex', alignItems: 'flex-start', gap: '0.75rem' }}>
        <Info size={18} style={{ color: 'var(--primary)', flexShrink: 0, marginTop: '2px' }} />
        <p style={{ margin: 0, fontSize: 'var(--font-sm)', color: 'var(--text-secondary)' }}>
          <strong style={{ color: 'var(--text)' }}>Tip:</strong> Promote highest class first (e.g. Class 8 → 9, then Class 6 → 7, down to Playgroup → Nursery) so newly moved students are not promoted twice.
        </p>
      </div>

      {/* Class selection card */}
      <div className="card" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
        <div className="form-section-label">Select Classes</div>

        <div className="form-grid">
          <div>
            <label className="form-label">Current Class (Source)</label>
            <select
              className="form-select"
              value={sourceClassId}
              onChange={e => handleSourceChange(e.target.value)}
            >
              <option value="">Select current class…</option>
              {classes.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name} — Rs {Number(c.monthly_fee).toLocaleString()} ({classCounts[c.id] || 0} active)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="form-label">Target Class (New Grade)</label>
            <select
              className="form-select"
              value={targetClassId}
              onChange={e => setTargetClassId(e.target.value)}
              disabled={!sourceClassId}
            >
              <option value="">Select target class…</option>
              {classes.filter(c => c.id !== sourceClassId).map(c => (
                <option key={c.id} value={c.id}>
                  {c.name} — Rs {Number(c.monthly_fee).toLocaleString()} ({classCounts[c.id] || 0} active)
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Native warning banner if target class already has active students */}
        {targetClass && targetOccupiedCount > 0 && (
          <div className="alert-banner warning">
            <AlertTriangle size={18} />
            <div>
              <strong>{targetClass.name} already has {targetOccupiedCount} active {targetOccupiedCount === 1 ? 'student' : 'students'}</strong>
              <p>If you haven&apos;t promoted {targetClass.name} yet, promote it first so existing students don&apos;t mix with incoming ones.</p>
            </div>
          </div>
        )}
      </div>

      {/* Roster */}
      {sourceClassId && (
        <>
          <div className="manager-toolbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
              <Users size={18} style={{ color: 'var(--primary)' }} />
              <span style={{ fontWeight: 700, color: 'var(--text)' }}>Class Roster</span>
              <span className="rec-badge teacher">
                {selectedIds.size} of {students.length} selected
              </span>
            </div>

            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <div className="manager-search-bar">
                <Search size={16} />
                <input
                  type="text"
                  placeholder="Filter students…"
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                />
              </div>
              <Button size="sm" variant="outline" onClick={toggleVisible} disabled={filteredStudents.length === 0}>
                {allVisibleSelected ? 'Deselect Shown' : 'Select Shown'}
              </Button>
            </div>
          </div>

          {loadingStudents ? (
            <div className="manager-loading">
              <Loader2 className="spin" size={20} />
              <span>Loading students…</span>
            </div>
          ) : students.length === 0 ? (
            <div className="empty-state">
              <Users size={44} />
              <p>No active students found in this class</p>
            </div>
          ) : (
            <div className="table-wrap" style={{ maxHeight: '420px', overflowY: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: '44px' }}></th>
                    <th>Student Name</th>
                    <th>Discount</th>
                    <th>Current Net Fee</th>
                    {targetClass && <th>New Net Fee ({targetClass.name})</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredStudents.map(s => {
                    const currentNet = Number(s.current_monthly_fee) || 0;
                    const nextNet = targetClass
                      ? calculateStudentNetFee(targetClass.monthly_fee, s.discount_type, s.discount_value)
                      : currentNet;
                    const diff = nextNet - currentNet;

                    return (
                      <tr
                        key={s.id}
                        onClick={() => toggleStudent(s.id)}
                        style={{ cursor: 'pointer', background: selectedIds.has(s.id) ? 'var(--primary-muted)' : undefined }}
                      >
                        <td>
                          <input
                            type="checkbox"
                            checked={selectedIds.has(s.id)}
                            onChange={() => {}}
                            aria-label={`Select ${s.first_name} ${s.last_name}`}
                            style={{ width: '16px', height: '16px', accentColor: 'var(--primary)', cursor: 'pointer' }}
                          />
                        </td>
                        <td style={{ fontWeight: 600, color: 'var(--text)' }}>{s.first_name} {s.last_name}</td>
                        <td style={{ color: s.discount_type && Number(s.discount_value) > 0 ? 'var(--success)' : 'var(--text-muted)' }}>
                          {formatDiscount(s.discount_type, s.discount_value)}
                        </td>
                        <td>Rs {currentNet.toLocaleString()}</td>
                        {targetClass && (
                          <td style={{ fontWeight: 600, color: 'var(--text)' }}>
                            Rs {nextNet.toLocaleString()}
                            {diff !== 0 && (
                              <span style={{
                                marginLeft: '6px',
                                fontSize: 'var(--font-xs)',
                                color: diff > 0 ? 'var(--primary)' : 'var(--success)',
                              }}>
                                ({diff > 0 ? '+' : ''}Rs {diff.toLocaleString()})
                              </span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {selectedIds.size > 0 && targetClass && (
            <div className="card" style={{
              padding: '1.25rem 1.5rem',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '1rem',
            }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700, fontSize: 'var(--font-md)', color: 'var(--text)' }}>
                  <span>{sourceClass?.name}</span>
                  <ArrowRight size={16} style={{ color: 'var(--primary)' }} />
                  <span>{targetClass.name}</span>
                  <span className="rec-badge teacher">{selectedIds.size} {selectedIds.size === 1 ? 'student' : 'students'}</span>
                </div>
                <p style={{ margin: '4px 0 0', color: 'var(--text-secondary)', fontSize: 'var(--font-sm)' }}>
                  Monthly net total: <strong>Rs {feeSummary.currentTotal.toLocaleString()}</strong> →{' '}
                  <strong style={{ color: 'var(--text)' }}>Rs {feeSummary.newTotal.toLocaleString()}</strong>
                  {feeSummary.delta !== 0 && (
                    <span style={{ color: 'var(--text-muted)' }}> ({feeSummary.delta > 0 ? '+' : ''}Rs {feeSummary.delta.toLocaleString()}/mo)</span>
                  )}
                </p>
              </div>
              <Button size="lg" onClick={() => setShowConfirm(true)}>
                <GraduationCap size={18} /> Promote Selected
              </Button>
            </div>
          )}
        </>
      )}

      {/* Confirmation Modal using native confirm-box styling */}
      {showConfirm && targetClass && (
        <div className="modal-backdrop" onClick={e => e.target === e.currentTarget && !promoting && setShowConfirm(false)}>
          <div className="confirm-box" style={{ maxWidth: '420px' }}>
            <GraduationCap size={40} color="var(--primary)" />
            <h3>Confirm Promotion</h3>
            <p>
              Promote <strong>{selectedIds.size} {selectedIds.size === 1 ? 'student' : 'students'}</strong> from{' '}
              <strong>{sourceClass?.name}</strong> to <strong>{targetClass.name}</strong>?
              <br />
              Monthly net total: <strong>Rs {feeSummary.currentTotal.toLocaleString()}</strong> →{' '}
              <strong>Rs {feeSummary.newTotal.toLocaleString()}</strong>.
              <br />
              Existing discounts stay applied; past months&apos; bills are unchanged.
            </p>
            {targetOccupiedCount > 0 && (
              <div className="alert-banner warning" style={{ textAlign: 'left', marginBottom: '1.25rem' }}>
                <AlertTriangle size={16} />
                <div>
                  <strong>{targetClass.name} has {targetOccupiedCount} active {targetOccupiedCount === 1 ? 'student' : 'students'}</strong>
                  <p>Confirm that {targetClass.name} has already been promoted if needed.</p>
                </div>
              </div>
            )}
            <div className="confirm-box-btns">
              <Button variant="secondary" onClick={() => setShowConfirm(false)} disabled={promoting}>
                Cancel
              </Button>
              <Button onClick={handlePromote} isLoading={promoting}>
                Confirm &amp; Promote
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default StudentPromotion;
