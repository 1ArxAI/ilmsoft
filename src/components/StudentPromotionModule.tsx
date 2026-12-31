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
      <div style={{ padding: '3rem', textAlign: 'center' }}>
        <Loader2 className="spin" size={32} style={{ color: 'var(--primary)', marginBottom: '1rem' }} />
        <p style={{ color: 'var(--text-muted)' }}>Initializing promotion utility...</p>
      </div>
    );
  }

  const isErrorFlash = flash?.startsWith('Error') || flash?.startsWith('Promotion failed');

  return (
    <div className="animate-fade-up">
      {flash && (
        <div className={`flash ${isErrorFlash ? 'error' : 'success'}`} style={{ marginBottom: '1.25rem' }}>
          {isErrorFlash ? <AlertCircle size={16} /> : <CheckCircle size={16} />}
          {flash}
        </div>
      )}

      {/* Top-down safety guidance */}
      <div style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: '0.75rem',
        padding: '0.875rem 1rem',
        marginBottom: '1.25rem',
        borderRadius: 'var(--radius-md)',
        background: 'var(--primary-light)',
        border: '1px solid var(--border)',
        fontSize: '0.875rem',
        color: 'var(--text)',
      }}>
        <Info size={18} style={{ color: 'var(--primary)', flexShrink: 0, marginTop: '2px' }} />
        <div>
          <strong>Promote highest class first</strong> (e.g. Class 8 → Class 9, then Class 6 → Class 7, down to Playgroup → Nursery) so newly promoted students are never promoted twice. Each student&apos;s fee is automatically updated to <em>new class fee − existing discount</em> for the next generated month.
        </div>
      </div>

      <div className="profile-card" style={{ padding: '1.5rem' }}>
        <div className="form-section-label" style={{ marginBottom: '1.25rem' }}>Promotion Workflow</div>

        <div style={{
          display: 'grid',
          gridTemplateColumns: '1fr auto 1fr',
          alignItems: 'center',
          gap: '1.25rem',
          marginBottom: '1.5rem',
        }}>
          <div>
            <label className="form-label" style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>Current Class (Source)</label>
            <select
              className="form-input"
              value={sourceClassId}
              onChange={e => handleSourceChange(e.target.value)}
              style={{ padding: '0.75rem' }}
            >
              <option value="">Select current class...</option>
              {classes.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name} — Rs {Number(c.monthly_fee).toLocaleString()} ({classCounts[c.id] || 0} active)
                </option>
              ))}
            </select>
          </div>

          <div style={{ paddingTop: '1.5rem' }}>
            <ArrowRight size={24} style={{ color: 'var(--border)' }} />
          </div>

          <div>
            <label className="form-label" style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>Target Class (New Grade)</label>
            <select
              className="form-input"
              value={targetClassId}
              onChange={e => setTargetClassId(e.target.value)}
              disabled={!sourceClassId}
              style={{ padding: '0.75rem' }}
            >
              <option value="">Select target class...</option>
              {classes.filter(c => c.id !== sourceClassId).map(c => (
                <option key={c.id} value={c.id}>
                  {c.name} — Rs {Number(c.monthly_fee).toLocaleString()} ({classCounts[c.id] || 0} active)
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Warning if target class already has active students */}
        {targetClass && targetOccupiedCount > 0 && (
          <div style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '0.75rem',
            padding: '0.875rem 1rem',
            marginBottom: '1.25rem',
            borderRadius: 'var(--radius-md)',
            background: 'var(--warning-light)',
            border: '1px solid var(--warning)',
            fontSize: '0.875rem',
            color: 'var(--text)',
          }}>
            <AlertTriangle size={18} style={{ color: 'var(--warning)', flexShrink: 0, marginTop: '2px' }} />
            <div>
              <strong>{targetClass.name} already has {targetOccupiedCount} active {targetOccupiedCount === 1 ? 'student' : 'students'}.</strong>{' '}
              If you haven&apos;t promoted {targetClass.name} yet, promote it first so existing students don&apos;t mix with incoming students.
            </div>
          </div>
        )}

        {sourceClassId && (
          <div className="student-roster-section animate-fade-up">
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '0.75rem',
              marginBottom: '1rem',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <Users size={20} style={{ color: 'var(--primary)' }} />
                <h4 style={{ margin: 0 }}>Class Roster</h4>
                <span className="rec-badge" style={{ background: 'var(--primary-light)', color: 'var(--primary)' }}>
                  {selectedIds.size} of {students.length} selected
                </span>
              </div>

              <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <div className="manager-search-bar" style={{ minWidth: '220px' }}>
                  <Search size={16} />
                  <input
                    type="text"
                    placeholder="Filter students..."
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
              <div style={{ padding: '3rem', textAlign: 'center' }}>
                <Loader2 className="spin" size={24} />
                <p>Loading students...</p>
              </div>
            ) : students.length === 0 ? (
              <div className="empty-state" style={{ padding: '3rem' }}>
                <Users size={40} style={{ opacity: 0.3 }} />
                <p>No active students found in this class.</p>
              </div>
            ) : (
              <div className="table-wrap" style={{ maxHeight: '400px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)' }}>
                <table className="data-table" style={{ margin: 0 }}>
                  <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--surface)' }}>
                    <tr>
                      <th style={{ width: '40px' }}></th>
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
                          style={{ cursor: 'pointer', background: selectedIds.has(s.id) ? 'var(--primary-light-alpha)' : 'transparent' }}
                        >
                          <td>
                            <input
                              type="checkbox"
                              checked={selectedIds.has(s.id)}
                              onChange={() => {}}
                              aria-label={`Select ${s.first_name} ${s.last_name}`}
                              style={{ width: '18px', height: '18px', accentColor: 'var(--primary)', cursor: 'pointer' }}
                            />
                          </td>
                          <td style={{ fontWeight: 600 }}>{s.first_name} {s.last_name}</td>
                          <td style={{ color: s.discount_type && Number(s.discount_value) > 0 ? 'var(--success)' : 'var(--text-muted)' }}>
                            {formatDiscount(s.discount_type, s.discount_value)}
                          </td>
                          <td>Rs {currentNet.toLocaleString()}</td>
                          {targetClass && (
                            <td style={{ fontWeight: 600 }}>
                              Rs {nextNet.toLocaleString()}
                              {diff !== 0 && (
                                <span style={{
                                  marginLeft: '6px',
                                  fontSize: '0.75rem',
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
              <div style={{
                marginTop: '1.5rem',
                padding: '1.25rem 1.5rem',
                background: 'var(--surface-hover)',
                borderRadius: 'var(--radius-lg)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '1rem',
                border: '1px solid var(--primary-light)',
              }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--text)' }}>
                    {sourceClass?.name} → {targetClass.name} ({selectedIds.size} {selectedIds.size === 1 ? 'student' : 'students'})
                  </div>
                  <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                    Monthly net billing: <strong>Rs {feeSummary.currentTotal.toLocaleString()}</strong> →{' '}
                    <strong style={{ color: 'var(--text)' }}>Rs {feeSummary.newTotal.toLocaleString()}</strong>
                    {feeSummary.delta !== 0 && (
                      <span> ({feeSummary.delta > 0 ? '+' : ''}Rs {feeSummary.delta.toLocaleString()}/mo)</span>
                    )}
                  </p>
                </div>
                <Button size="lg" onClick={() => setShowConfirm(true)}>
                  <GraduationCap size={18} /> Promote Selected Students
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Confirmation Modal */}
      {showConfirm && targetClass && (
        <div className="modal-backdrop">
          <div className="modal-box" style={{ maxWidth: '440px', textAlign: 'center' }}>
            <div className="modal-body" style={{ padding: '2rem' }}>
              <div style={{
                width: '64px', height: '64px', background: 'var(--primary-light)',
                color: 'var(--primary)', borderRadius: '50%', display: 'flex',
                alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.25rem',
              }}>
                <GraduationCap size={32} />
              </div>
              <h3 style={{ marginBottom: '0.75rem' }}>Confirm Promotion</h3>
              <p style={{ color: 'var(--text-muted)', lineHeight: 1.5, marginBottom: '1rem' }}>
                Promote <strong>{selectedIds.size} {selectedIds.size === 1 ? 'student' : 'students'}</strong> from{' '}
                <strong>{sourceClass?.name}</strong> to <strong>{targetClass.name}</strong>?
              </p>
              <div style={{
                padding: '0.75rem 1rem',
                borderRadius: 'var(--radius-md)',
                background: 'var(--surface-hover)',
                fontSize: '0.875rem',
                marginBottom: '1rem',
              }}>
                Monthly net total: <strong>Rs {feeSummary.currentTotal.toLocaleString()}</strong> →{' '}
                <strong>Rs {feeSummary.newTotal.toLocaleString()}</strong>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                  Existing discounts are preserved; past months&apos; bills are unchanged.
                </div>
              </div>

              {targetOccupiedCount > 0 && (
                <div style={{
                  padding: '0.75rem',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--warning-light)',
                  border: '1px solid var(--warning)',
                  fontSize: '0.82rem',
                  textAlign: 'left',
                  marginBottom: '1rem',
                }}>
                  <strong>Heads up:</strong> {targetClass.name} already has {targetOccupiedCount} active {targetOccupiedCount === 1 ? 'student' : 'students'}. Make sure you promoted {targetClass.name} first if needed.
                </div>
              )}

              <div style={{ marginTop: '1.5rem', display: 'flex', gap: '1rem' }}>
                <Button variant="secondary" fullWidth onClick={() => setShowConfirm(false)} disabled={promoting}>
                  Cancel
                </Button>
                <Button fullWidth onClick={handlePromote} isLoading={promoting}>
                  Confirm &amp; Promote
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default StudentPromotion;
