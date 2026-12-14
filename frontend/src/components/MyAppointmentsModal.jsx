import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X, CalendarX, Clock } from "@phosphor-icons/react";
import { AppointmentsAPI } from "../services/resources";
import { formatDateLong, formatDuration } from "../services/format";
import { getSavedBooking, getSavedPhone } from "../services/myBookings";

// Tela pública onde o próprio cliente vê os agendamentos futuros dele
// (pelo telefone) e cancela, informando o código recebido ao agendar.
export default function MyAppointmentsModal({ open, onClose }) {
  const [phone, setPhone] = useState("");
  const [list, setList] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [cancelingId, setCancelingId] = useState(null);
  const [codes, setCodes] = useState({});
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (open) {
      const saved = getSavedPhone();
      setPhone(saved);
      setList(null);
      setError("");
      setMessage("");
      setCodes({});
      setCancelingId(null);
      if (saved) search(saved);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function search(p = phone) {
    setLoading(true);
    setError("");
    setMessage("");
    try {
      const rows = await AppointmentsAPI.mine(p);
      setList(rows);
      // Preenche automaticamente o código dos agendamentos feitos neste aparelho
      const prefilled = {};
      rows.forEach((a) => {
        const saved = getSavedBooking(a.id);
        if (saved?.code) prefilled[a.id] = saved.code;
      });
      setCodes(prefilled);
    } catch (e) {
      setList(null);
      setError(e?.response?.data?.error || "Não foi possível buscar seus agendamentos.");
    } finally {
      setLoading(false);
    }
  }

  async function cancel(appt) {
    if (!window.confirm(`Cancelar o agendamento de ${formatDateLong(appt.date)} às ${appt.time}?`)) return;
    setCancelingId(appt.id);
    setError("");
    setMessage("");
    try {
      await AppointmentsAPI.cancelPublic(appt.id, phone, codes[appt.id]);
      setList((l) => l.filter((a) => a.id !== appt.id));
      setMessage("Agendamento cancelado. O horário foi liberado.");
    } catch (e) {
      setError(e?.response?.data?.error || "Não foi possível cancelar o agendamento.");
    } finally {
      setCancelingId(null);
    }
  }

  if (!open) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        style={{ position: "fixed", inset: 0, background: "rgba(6,6,8,0.72)", backdropFilter: "blur(6px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200, padding: 20 }}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96 }}
          transition={{ duration: 0.25, ease: [0.2, 0.8, 0.2, 1] }}
          onClick={(e) => e.stopPropagation()}
          className="glass-strong"
          style={{ width: "100%", maxWidth: 560, maxHeight: "88vh", overflowY: "auto", padding: 30, position: "relative" }}
        >
          <button onClick={onClose} className="glass" style={{ position: "absolute", top: 18, right: 18, width: 32, height: 32, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <X size={16} />
          </button>

          <div style={{ fontSize: 12, color: "var(--gold)", fontFamily: "'JetBrains Mono'", letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 6 }}>Não vai conseguir ir?</div>
          <h3 style={{ fontSize: 26, marginBottom: 18 }}>Meus agendamentos</h3>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              search();
            }}
            style={{ display: "flex", gap: 10, alignItems: "flex-end", marginBottom: 18 }}
          >
            <div className="field" style={{ flex: 1, marginBottom: 0 }}>
              <label>Telefone usado no agendamento</label>
              <input type="tel" placeholder="(41) 90000-0000" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <button className="btn btn-gold" type="submit" disabled={loading || phone.replace(/\D/g, "").length < 10}>
              {loading ? "Buscando..." : "Buscar"}
            </button>
          </form>

          {error && <div style={{ color: "var(--danger)", fontSize: 13, marginBottom: 14 }}>{error}</div>}
          {message && <div style={{ color: "var(--ok)", fontSize: 13, marginBottom: 14 }}>{message}</div>}

          {list && list.length === 0 && (
            <div className="empty-state">
              <CalendarX size={30} style={{ marginBottom: 8, opacity: 0.6 }} />
              <br />Nenhum agendamento futuro encontrado para esse telefone.
            </div>
          )}

          {list && list.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {list.map((a) => (
                <div key={a.id} className="glass" style={{ padding: 16 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 15, textTransform: "capitalize" }}>{formatDateLong(a.date)}</div>
                      <div style={{ fontSize: 13, color: "var(--silver-dim)", marginTop: 3 }}>
                        <Clock size={12} style={{ verticalAlign: "-1px" }} /> {a.time} · {a.serviceName} ({formatDuration(a.duration)}) · {a.barberName}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 10, alignItems: "flex-end", marginTop: 12 }}>
                    {a.requiresCode && (
                      <div className="field" style={{ flex: 1, marginBottom: 0 }}>
                        <label>Código de cancelamento</label>
                        <input
                          type="text"
                          className="mono"
                          placeholder="Ex.: 7KQ2MX"
                          maxLength={6}
                          value={codes[a.id] || ""}
                          onChange={(e) => setCodes((c) => ({ ...c, [a.id]: e.target.value.toUpperCase() }))}
                        />
                      </div>
                    )}
                    <button
                      className="btn btn-ghost"
                      style={{ color: "var(--danger)", borderColor: "var(--danger)", marginLeft: "auto" }}
                      disabled={cancelingId === a.id || (a.requiresCode && (codes[a.id] || "").trim().length < 6)}
                      onClick={() => cancel(a)}
                    >
                      {cancelingId === a.id ? "Cancelando..." : "Cancelar agendamento"}
                    </button>
                  </div>
                </div>
              ))}
              <p style={{ fontSize: 12.5, color: "var(--silver-dim)", marginTop: 4 }}>
                O código de cancelamento aparece na tela de confirmação do agendamento. Perdeu o código? Fale com a barbearia pelo WhatsApp.
              </p>
            </div>
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
