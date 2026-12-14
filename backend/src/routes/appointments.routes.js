const express = require("express");
const { requireAuth } = require("../middleware/auth");
const Appointments = require("../models/appointments.model");
const Services = require("../models/services.model");
const Barbers = require("../models/barbers.model");
const Transactions = require("../models/transactions.model");
const Settings = require("../models/settings.model");
const ClientPlans = require("../models/clientPlans.model");
const { generateSlots, todayISO, nowMinutesOfDay, timeToMin } = require("../utils/slots");
const { normalizePhone } = require("../models/clients.model");

const router = express.Router();

// Público: horários disponíveis para um barbeiro/serviço/data
router.get("/slots", async (req, res) => {
  const { barberId, date, serviceId } = req.query;
  if (!barberId || !date || !serviceId) {
    return res.status(400).json({ error: "barberId, date e serviceId são obrigatórios." });
  }
  const service = await Services.getService(serviceId);
  if (!service) return res.status(404).json({ error: "Serviço não encontrado." });
  const settings = await Settings.getSettings();
  const existing = await Appointments.activeForBarberOnDate(barberId, date);
  const slots = generateSlots({
    hours: settings.hours,
    dateISO: date,
    durationMin: service.duration,
    existingAppointments: existing,
  });
  res.json({ slots });
});

// Público: criar agendamento
router.post("/", async (req, res) => {
  const { barberId, serviceId, date, time, clientName, clientPhone } = req.body || {};
  if (!barberId || !serviceId || !date || !time || !clientName || !clientPhone) {
    return res.status(400).json({ error: "Preencha todos os campos do agendamento." });
  }
  const service = await Services.getService(serviceId);
  if (!service) return res.status(404).json({ error: "Serviço não encontrado." });
  const barber = await Barbers.getBarber(barberId);
  if (!barber) return res.status(404).json({ error: "Barbeiro não encontrado." });

  // Revalida colisão de horário no servidor (nunca confia só no frontend)
  const existing = await Appointments.activeForBarberOnDate(barberId, date);
  const settings = await Settings.getSettings();
  const validSlots = generateSlots({
    hours: settings.hours,
    dateISO: date,
    durationMin: service.duration,
    existingAppointments: existing,
  });
  if (!validSlots.includes(time)) {
    return res.status(409).json({ error: "Esse horário não está mais disponível. Escolha outro." });
  }

  const appt = await Appointments.createAppointment({
    barberId,
    serviceId,
    date,
    time,
    duration: service.duration,
    price: service.price,
    clientName,
    clientPhone,
    status: "confirmado",
  });
  res.status(201).json(appt);
});

// O agendamento ainda não começou? (no horário de Brasília)
function isUpcoming(appt) {
  const today = todayISO();
  if (appt.date > today) return true;
  if (appt.date < today) return false;
  return timeToMin(appt.time) > nowMinutesOfDay();
}

function publicView(a) {
  return {
    id: a.id,
    date: a.date,
    time: a.time,
    duration: a.duration,
    price: a.price,
    barberName: a.barberName || "",
    serviceName: a.serviceName || "",
    // Agendamentos feitos antes desta versão não têm código.
    requiresCode: !!a.cancelCode,
  };
}

// Público: cliente consulta os próprios agendamentos futuros pelo telefone
router.get("/mine", async (req, res) => {
  const phone = normalizePhone(req.query.phone);
  if (phone.length < 10) return res.status(400).json({ error: "Informe o telefone com DDD." });
  const rows = await Appointments.confirmedByPhone(phone);
  res.json(rows.filter(isUpcoming).map(publicView));
});

// Público: cliente cancela o próprio agendamento (telefone + código)
router.post("/:id/cancel-public", async (req, res) => {
  const { phone, code } = req.body || {};
  const appt = await Appointments.getAppointment(req.params.id);
  const samePhone = appt && normalizePhone(phone) && appt.clientPhone === normalizePhone(phone);
  if (!appt || appt.isBlock || !samePhone) {
    return res.status(404).json({ error: "Agendamento não encontrado para esse telefone." });
  }
  if (appt.cancelCode && String(code || "").trim().toUpperCase() !== appt.cancelCode) {
    return res.status(403).json({ error: "Código de cancelamento incorreto." });
  }
  if (appt.status !== "confirmado") {
    return res.status(409).json({ error: "Esse agendamento não pode mais ser cancelado." });
  }
  if (!isUpcoming(appt)) {
    return res.status(409).json({ error: "O horário desse agendamento já passou." });
  }
  const note = [appt.note, "Cancelado pelo cliente pelo site."].filter(Boolean).join(" — ");
  await Appointments.updateAppointment(appt.id, { status: "cancelado", note });
  res.json({ ok: true });
});

// Protegido: listar (agenda do admin)
router.get("/", requireAuth, async (req, res) => {
  const { date, dateFrom, dateTo, barberId, status } = req.query;
  res.json(await Appointments.listAppointments({ date, dateFrom, dateTo, barberId, status }));
});

// Protegido: criar via admin (permite bloqueio de horário)
router.post("/admin", requireAuth, async (req, res) => {
  const { barberId, serviceId, date, time, clientName, clientPhone, isBlock, duration, note } = req.body || {};
  if (!barberId || !date || !time) return res.status(400).json({ error: "Barbeiro, data e horário são obrigatórios." });

  let price = 0;
  let finalDuration = duration || 30;
  if (!isBlock) {
    const service = await Services.getService(serviceId);
    if (!service) return res.status(404).json({ error: "Serviço não encontrado." });
    price = service.price;
    finalDuration = service.duration;
  }
  const appt = await Appointments.createAppointment({
    barberId,
    serviceId: isBlock ? null : serviceId,
    date,
    time,
    duration: finalDuration,
    price,
    clientName: isBlock ? clientName || "Bloqueado" : clientName,
    clientPhone: isBlock ? "" : clientPhone,
    status: isBlock ? "bloqueado" : "confirmado",
    isBlock: !!isBlock,
    note,
  });
  res.status(201).json(appt);
});

// Protegido: editar/reagendar
router.put("/:id", requireAuth, async (req, res) => {
  const current = await Appointments.getAppointment(req.params.id);
  if (!current) return res.status(404).json({ error: "Agendamento não encontrado." });
  const patch = { ...req.body };
  if (patch.serviceId && patch.serviceId !== current.serviceId) {
    const service = await Services.getService(patch.serviceId);
    if (service) {
      patch.duration = service.duration;
      patch.price = service.price;
    }
  }
  const updated = await Appointments.updateAppointment(req.params.id, patch);
  res.json(updated);
});

// Protegido: concluir atendimento -> gera receita automaticamente
// (ou consome um crédito de mensalista, se o admin escolher isso no modal do front)
router.post("/:id/complete", requireAuth, async (req, res) => {
  const { consumeCreditType } = req.body || {};
  const appt = await Appointments.getAppointment(req.params.id);
  if (!appt) return res.status(404).json({ error: "Agendamento não encontrado." });
  if (appt.isBlock) return res.status(400).json({ error: "Bloqueios não podem ser concluídos." });

  await Appointments.updateAppointment(req.params.id, { status: "concluido" });

  // Mensalista consumindo crédito do plano: não gera lançamento novo no caixa
  // (o valor já entrou como receita quando o plano foi ativado/renovado).
  if (consumeCreditType && appt.clientId) {
    const active = await ClientPlans.getActiveForClient(appt.clientId);
    if (active) {
      try {
        await ClientPlans.consumeCredit(active.clientPlan.id, consumeCreditType, appt.id);
        return res.json({ ...(await Appointments.getAppointment(req.params.id)), creditConsumed: true });
      } catch (e) {
        return res.status(e.status || 500).json({ error: e.message || "Não foi possível consumir o crédito." });
      }
    }
  }

  const already = await Transactions.findByAppointment(appt.id);
  if (!already) {
    const service = await Services.getService(appt.serviceId);
    await Transactions.createTransaction({
      type: "receita",
      description: `${service?.name || "Serviço"} — ${appt.clientName}`,
      value: appt.price,
      date: appt.date,
      barberId: appt.barberId,
      serviceId: appt.serviceId,
      appointmentId: appt.id,
    });
  }
  res.json(await Appointments.getAppointment(req.params.id));
});

// Protegido: cancelar
router.post("/:id/cancel", requireAuth, async (req, res) => {
  const appt = await Appointments.updateAppointment(req.params.id, { status: "cancelado" });
  if (!appt) return res.status(404).json({ error: "Agendamento não encontrado." });
  res.json(appt);
});

module.exports = router;
