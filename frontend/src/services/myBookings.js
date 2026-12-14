// Guarda no aparelho do cliente os agendamentos feitos por ele (id + código
// de cancelamento), para que ele possa cancelar sem precisar digitar o código.
const KEY = "mb_my_bookings";
const PHONE_KEY = "mb_my_phone";

function readAll() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
}

export function saveBooking(appt) {
  if (!appt?.id || !appt?.cancelCode) return;
  try {
    const all = readAll();
    all[appt.id] = { code: appt.cancelCode, date: appt.date };
    localStorage.setItem(KEY, JSON.stringify(all));
    if (appt.clientPhone) localStorage.setItem(PHONE_KEY, appt.clientPhone);
  } catch {
    // localStorage indisponível (modo anônimo etc.) — o cliente ainda tem o código na tela
  }
}

export function getSavedBooking(id) {
  return readAll()[id] || null;
}

export function getSavedPhone() {
  try {
    return localStorage.getItem(PHONE_KEY) || "";
  } catch {
    return "";
  }
}
