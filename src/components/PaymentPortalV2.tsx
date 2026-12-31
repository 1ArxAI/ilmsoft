import { sanitizeSearchTerm } from '../lib/validation';
import { buildWhatsAppUrl } from '../lib/whatsapp';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useSWRConfig } from 'swr';
import { supabase, fetchAll } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { Button } from './ui/Button';
import { 
    Search, CreditCard, CheckCircle, AlertCircle, 
    ArrowLeft, Loader2, DollarSign, Printer, MessageCircle
} from 'lucide-react';
import { useFlashMessage } from '../hooks/useFlashMessage';
import { useDebounce } from '../hooks/useDebounce';
import './managers.css';

interface ParentSummary {
  id: string;
  first_name: string;
  last_name: string;
  contact: string;
  balance: number;
}

export const PaymentPortalV2 = ({ 
  schoolId,
  initialParentId,
  onPrintReceipt
}: { 
  schoolId: string;
  initialParentId?: string;
  onPrintReceipt?: (pid: string) => void;
}) => {
  const { profile } = useAuth();
  const { mutate: globalMutate } = useSWRConfig();
  const { flash, showFlash } = useFlashMessage();
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [parents, setParents] = useState<ParentSummary[]>([]);
  const [selectedParent, setSelectedParent] = useState<ParentSummary | null>(null);
  
  // Payment Form
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [lastPayment, setLastPayment] = useState<{ id: string; amount: number; method: string; balanceAfter: number } | null>(null);

  const loadParents = useCallback(async () => {
    setLoading(true);
    try {
      const term = sanitizeSearchTerm(debouncedSearch);
      const { data, error } = await fetchAll((from, to) => supabase
        .from('parents')
        .select(`
          id, first_name, last_name, contact,
          parent_balances ( balance )
        `)
        .eq('school_id', schoolId)
        .eq('is_active', true)
        .or(`first_name.ilike.%${term}%,last_name.ilike.%${term}%,contact.ilike.%${term}%`)
        .order('first_name').order('id')
        .range(from, to));

      if (error) throw error;

      const formatted = data.map((p: any) => ({
        id: p.id,
        first_name: p.first_name,
        last_name: p.last_name,
        contact: p.contact,
        balance: p.parent_balances?.[0]?.balance || 0
      })).sort((a, b) => {
        // Sort by balance: negative (due) first, then zero, then positive (advance).
        // For equal balances, maintain the alphabetical order from the DB query.
        if (a.balance !== b.balance) {
            return a.balance - b.balance;
        }
        return 0; 
      });

      setParents(formatted);

    } catch (err: any) {
      showFlash('Error loading parents: ' + err.message);
    } finally {
      setLoading(false);
    }
  }, [schoolId, debouncedSearch, showFlash]);

  // Deep link: select the requested parent once, when the list that contains it arrives.
  const deepLinkedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialParentId || deepLinkedRef.current === initialParentId) return;
    const target = parents.find(p => p.id === initialParentId);
    if (target) { deepLinkedRef.current = initialParentId; setSelectedParent(target); }
  }, [parents, initialParentId]);

  useEffect(() => {
    loadParents();
  }, [loadParents]);

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedParent || !amount || parseFloat(amount) <= 0) return;

    setSaving(true);
    try {
      const paidAmount = parseFloat(amount);
      const { data: inserted, error } = await supabase
        .from('payments')
        .insert([{
          school_id: schoolId,
          parent_id: selectedParent.id,
          received_amount: paidAmount,
          payment_method: method,
          notes: notes,
          received_at: new Date().toISOString()
        }])
        .select('id')
        .single();

      if (error) throw error;

      showFlash('Payment recorded successfully!');
      setAmount('');
      setNotes('');
      // Refresh balance
      const { data: newBal } = await supabase
        .from('parent_balances')
        .select('balance')
        .eq('parent_id', selectedParent.id)
        .single();
      
      const updatedBalance = newBal ? Number(newBal.balance) : selectedParent.balance + paidAmount;
      if (newBal) {
        setSelectedParent({ ...selectedParent, balance: updatedBalance });
      }
      if (inserted) {
        setLastPayment({ id: inserted.id, amount: paidAmount, method, balanceAfter: updatedBalance });
      }
      loadParents(); // Refresh list too
      globalMutate(key => Array.isArray(key) && key[1] === schoolId && (key[0] === 'parent-dues' || key[0] === 'fee-stats' || key[0] === 'ledger-parents'));
    } catch (err: any) {
      showFlash('Error: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="manager">
      <div className="manager-toolbar">
        <div className="manager-title">
          <CreditCard size={24} />
          <div>
            <h3>Receive Payment</h3>
            <p>Record money received from parents</p>
          </div>
        </div>
        {!selectedParent && (
          <div className="manager-search-bar">
            <Search size={18} />
            <input
              type="text"
              placeholder="Search parent..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        )}
      </div>

      {flash && (
        <div className={`flash ${flash.startsWith('Error') ? 'error' : 'success'}`}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            {flash.startsWith('Error') ? <AlertCircle size={16} /> : <CheckCircle size={16} />}
            {flash}
          </div>
        </div>
      )}

      {!selectedParent ? (
        <div className="table-wrap animate-fade-up">
          <table className="data-table">
            <thead>
              <tr>
                <th>Parent Name</th>
                <th>Contact</th>
                <th style={{ textAlign: 'right' }}>Current Balance</th>
                <th style={{ textAlign: 'center' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={4} className="manager-loading">
                    <Loader2 className="spin" /> Loading parents...
                  </td>
                </tr>
              ) : parents.length === 0 ? (
                <tr>
                  <td colSpan={4} className="empty-state">No parents found.</td>
                </tr>
              ) : (
                parents.map(p => (
                  <tr key={p.id}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        <div className="record-avatar" style={{ width: '32px', height: '32px', fontSize: '0.8rem' }}>
                          {p.first_name[0]}{p.last_name[0]}
                        </div>
                        <span style={{ fontWeight: 600 }}>{p.first_name} {p.last_name}</span>
                      </div>
                    </td>
                    <td>{p.contact}</td>
                    <td style={{ 
                      textAlign: 'right', 
                      fontWeight: 700,
                      color: p.balance < 0 ? 'var(--danger)' : 'var(--success)'
                    }}>
                      Rs. {p.balance.toLocaleString()}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <Button size="sm" variant="outline" onClick={() => { setSelectedParent(p); setAmount(''); setNotes(''); setLastPayment(null); }}>
                        Collect Payment
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="record-card" style={{ gridColumn: 'span 2', display: 'block' }}>
            <Button variant="ghost" onClick={() => { setSelectedParent(null); setLastPayment(null); }} style={{ marginBottom: '1rem' }}>
              <ArrowLeft size={18} /> Back to List
            </Button>
            
            <div style={{ marginBottom: '1.5rem' }}>
              <h3 style={{ margin: 0 }}>Collecting for {selectedParent.first_name} {selectedParent.last_name}</h3>
              <p style={{ color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                Current Balance: <strong style={{ color: selectedParent.balance < 0 ? 'var(--danger)' : 'var(--success)' }}>
                  {selectedParent.balance < 0
                    ? `Rs. ${Math.round(-selectedParent.balance).toLocaleString()} due`
                    : selectedParent.balance > 0
                      ? `Rs. ${Math.round(selectedParent.balance).toLocaleString()} advance`
                      : 'Rs. 0 (Cleared)'}
                </strong>
              </p>
            </div>

            <form onSubmit={handleRecordPayment} className="form-grid">
              <div className="form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '6px' }}>
                  <label className="form-label" style={{ marginBottom: 0 }}>Amount Received (PKR)</label>
                  {selectedParent.balance < 0 && (
                    <button
                      type="button"
                      className="rec-badge teacher"
                      style={{ border: 'none', cursor: 'pointer' }}
                      onClick={() => {
                        setAmount(String(Math.round(-selectedParent.balance)));
                        setLastPayment(null);
                      }}
                    >
                      Fill full due (Rs {Math.round(-selectedParent.balance).toLocaleString()})
                    </button>
                  )}
                </div>
                <input
                  type="number"
                  required
                  min="1"
                  step="any"
                  className="form-input"
                  value={amount}
                  onChange={(e) => {
                    setAmount(e.target.value);
                    setLastPayment(null); // Reset when starting new entry
                  }}
                  placeholder="0"
                />
              </div>

              <div className="form-group">
                <label className="form-label">Payment Method</label>
                <select 
                  className="form-select"
                  value={method}
                  onChange={(e) => setMethod(e.target.value)}
                >
                  <option value="cash">Cash</option>
                  <option value="bank">Bank Transfer</option>
                  <option value="cheque">Cheque</option>
                  <option value="other">Other</option>
                </select>
              </div>

              <div className="span-2 form-group">
                <label className="form-label">Notes</label>
                <textarea
                  className="form-textarea"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Any additional details..."
                  rows={3}
                />
              </div>

              <div className="span-2" style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                <Button 
                  type="submit" 
                  variant="primary" 
                  style={{ flex: '1 1 200px' }}
                  isLoading={saving}
                >
                  <DollarSign size={18} />
                  Record Payment
                </Button>
                
                {lastPayment && (
                  <>
                    <Button 
                      type="button"
                      variant="outline" 
                      style={{ flex: '1 1 160px' }}
                      onClick={() => onPrintReceipt?.(lastPayment.id)}
                    >
                      <Printer size={18} />
                      Print Receipt
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      style={{ flex: '1 1 180px', borderColor: 'var(--success)', color: 'var(--success)' }}
                      onClick={() => {
                        const schoolName = profile?.school_name || 'School';
                        const statusLine = lastPayment.balanceAfter < 0
                          ? `Remaining Due: Rs ${Math.round(-lastPayment.balanceAfter).toLocaleString()}`
                          : lastPayment.balanceAfter > 0
                            ? `Advance Balance: Rs ${Math.round(lastPayment.balanceAfter).toLocaleString()}`
                            : 'Balance: Cleared (Rs 0)';
                        const msg = `Payment Receipt — ${schoolName}\n\nDear ${selectedParent.first_name} ${selectedParent.last_name},\nWe received Rs ${lastPayment.amount.toLocaleString()} (${lastPayment.method}) on ${new Date().toLocaleDateString('en-PK')}.\n${statusLine}\n\nThank you!`;
                        const url = buildWhatsAppUrl(selectedParent.contact, msg);
                        if (!url) {
                          showFlash('Error: No valid phone number on file for this parent.');
                          return;
                        }
                        window.open(url, '_blank', 'noopener,noreferrer');
                      }}
                    >
                      <MessageCircle size={18} />
                      WhatsApp Receipt
                    </Button>
                  </>
                )}
              </div>
            </form>
          </div>
        )}
      </div>
    );
  };
