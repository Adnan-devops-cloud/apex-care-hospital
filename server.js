
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const mysql = require("mysql2/promise");

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(helmet());
app.use(cors({ origin: process.env.CORS_ORIGIN || "*" }));
app.use(express.json({ limit: "20kb" }));
app.use(rateLimit({ windowMs: 60 * 1000, limit: 100 }));

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME || "apexhospital",
  waitForConnections: true,
  connectionLimit: 5,
  queueLimit: 0,
  connectTimeout: 10000
});

app.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.status(200).json({ status: "ok", database: "connected" });
  } catch (_error) {
    res.status(503).json({ status: "error", database: "unavailable" });
  }
});

app.get("/api/departments", async (_req, res) => {
  try {
    const [rows] = await pool.query("SELECT id, name FROM departments ORDER BY name");
    res.json(rows);
  } catch (error) {
    console.error("GET departments:", error.message);
    res.status(500).json({ error: "Could not load departments" });
  }
});

app.get("/api/doctors", async (req, res) => {
  try {
    const params = [];
    let sql = `SELECT d.id, d.name, d.specialization, d.available,
                      dep.id AS department_id, dep.name AS department
               FROM doctors d JOIN departments dep ON dep.id = d.department_id
               WHERE d.available = TRUE`;
    if (req.query.department_id) {
      sql += " AND dep.id = ?";
      params.push(Number(req.query.department_id));
    }
    sql += " ORDER BY d.name";
    const [rows] = await pool.query(sql, params);
    res.json(rows);
  } catch (error) {
    console.error("GET doctors:", error.message);
    res.status(500).json({ error: "Could not load doctors" });
  }
});

app.post("/api/appointments", async (req, res) => {
  const {
    patient_name, patient_email, patient_phone,
    doctor_id, appointment_date, appointment_time, reason = ""
  } = req.body || {};

  if (!patient_name || !patient_email || !patient_phone ||
      !doctor_id || !appointment_date || !appointment_time) {
    return res.status(400).json({ error: "Please provide all required appointment fields" });
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patient_email)) {
    return res.status(400).json({ error: "Enter a valid email address" });
  }

  if (!Number.isInteger(Number(doctor_id)) || Number(doctor_id) < 1) {
    return res.status(400).json({ error: "Invalid doctor_id" });
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(appointment_date) ||
      !/^\d{2}:\d{2}(:\d{2})?$/.test(appointment_time)) {
    return res.status(400).json({ error: "Use date YYYY-MM-DD and time HH:MM" });
  }

  try {
    const [doctorRows] = await pool.query(
      "SELECT id FROM doctors WHERE id = ? AND available = TRUE",
      [Number(doctor_id)]
    );

    if (!doctorRows.length) {
      return res.status(404).json({ error: "Doctor not found" });
    }

    const [result] = await pool.execute(
      `INSERT INTO appointments
       (patient_name, patient_email, patient_phone, doctor_id,
        appointment_date, appointment_time, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        patient_name.trim(),
        patient_email.trim().toLowerCase(),
        patient_phone.trim(),
        Number(doctor_id),
        appointment_date,
        appointment_time.length === 5 ? `${appointment_time}:00` : appointment_time,
        String(reason).trim().slice(0, 500)
      ]
    );

    res.status(201).json({
      message: "Appointment booked",
      appointment_id: result.insertId
    });
  } catch (error) {
    console.error("POST appointment:", error.message);
    res.status(500).json({ error: "Could not book appointment" });
  }
});

app.get("/api/appointments", async (req, res) => {
  const email = String(req.query.email || "").trim().toLowerCase();

  if (!email) {
    return res.status(400).json({ error: "Provide patient email as ?email=..." });
  }

  try {
    const [rows] = await pool.execute(
      `SELECT a.id, a.patient_name, a.patient_email, a.patient_phone,
              a.appointment_date, a.appointment_time, a.reason, a.status,
              d.name AS doctor, d.specialization, dep.name AS department
       FROM appointments a
       JOIN doctors d ON d.id = a.doctor_id
       JOIN departments dep ON dep.id = d.department_id
       WHERE a.patient_email = ?
       ORDER BY a.appointment_date DESC, a.appointment_time DESC`,
      [email]
    );

    res.json(rows);
  } catch (error) {
    console.error("GET appointments:", error.message);
    res.status(500).json({ error: "Could not load appointments" });
  }
});

app.patch("/api/appointments/:id/cancel", async (req, res) => {
  const id = Number(req.params.id);
  const email = String(req.body?.email || "").trim().toLowerCase();

  if (!Number.isInteger(id) || id < 1 || !email) {
    return res.status(400).json({
      error: "Valid appointment ID and patient email are required"
    });
  }

  try {
    const [result] = await pool.execute(
      `UPDATE appointments SET status = 'CANCELLED'
       WHERE id = ? AND patient_email = ? AND status = 'BOOKED'`,
      [id, email]
    );

    if (!result.affectedRows) {
      return res.status(404).json({
        error: "Active appointment not found for this email"
      });
    }

    res.json({ message: "Appointment cancelled" });
  } catch (error) {
    console.error("CANCEL appointment:", error.message);
    res.status(500).json({ error: "Could not cancel appointment" });
  }
});

app.use((_req, res) => {
  res.status(404).json({ error: "Route not found" });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`APEX Hospital API listening on port ${PORT}`);
});
