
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

app.use(rateLimit({
  windowMs: 60 * 1000,
  limit: 100
}));

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME || "apexhospital",
  waitForConnections: true,
  connectionLimit: 5,
  queueLimit: 0
});

// DATABASE HEALTH CHECK
app.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.status(200).json({
      status: "ok",
      database: "connected"
    });
  } catch (error) {
    console.error("Database health check:", error.message);
    res.status(503).json({
      status: "error",
      database: "unavailable"
    });
  }
});

// GET DEPARTMENTS
app.get("/api/departments", async (_req, res) => {
  try {
    const [rows] = await pool.query(
      "SELECT id, name FROM departments ORDER BY name"
    );
    res.json(rows);
  } catch (error) {
    console.error(error.message);
    res.status(500).json({ error: "Could not load departments" });
  }
});

// GET DOCTORS
app.get("/api/doctors", async (req, res) => {
  try {
    let sql = `
      SELECT d.id, d.name, d.specialization, d.available,
             dep.id AS department_id,
             dep.name AS department
      FROM doctors d
      JOIN departments dep ON dep.id = d.department_id
      WHERE d.available = TRUE
    `;

    const params = [];

    if (req.query.department_id) {
      sql += " AND dep.id = ?";
      params.push(Number(req.query.department_id));
    }

    sql += " ORDER BY d.name";

    const [rows] = await pool.query(sql, params);
    res.json(rows);
  } catch (error) {
    console.error(error.message);
    res.status(500).json({ error: "Could not load doctors" });
  }
});

// BOOK APPOINTMENT
app.post("/api/appointments", async (req, res) => {
  const {
    patient_name,
    patient_email,
    patient_phone,
    doctor_id,
    appointment_date,
    appointment_time,
    reason = ""
  } = req.body || {};

  if (
    !patient_name ||
    !patient_email ||
    !patient_phone ||
    !doctor_id ||
    !appointment_date ||
    !appointment_time
  ) {
    return res.status(400).json({
      error: "Please provide all required appointment fields"
    });
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patient_email)) {
    return res.status(400).json({
      error: "Enter a valid email address"
    });
  }

  try {
    const [doctors] = await pool.query(
      "SELECT id FROM doctors WHERE id = ? AND available = TRUE",
      [Number(doctor_id)]
    );

    if (!doctors.length) {
      return res.status(404).json({
        error: "Doctor not found"
      });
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
        appointment_time.length === 5
          ? `${appointment_time}:00`
          : appointment_time,
        String(reason).trim().slice(0, 500)
      ]
    );

    res.status(201).json({
      message: "Appointment booked successfully",
      appointment_id: result.insertId
    });
  } catch (error) {
    console.error(error.message);
    res.status(500).json({
      error: "Could not book appointment"
    });
  }
});

// GET PATIENT APPOINTMENTS
app.get("/api/appointments", async (req, res) => {
  const email = String(req.query.email || "")
    .trim()
    .toLowerCase();

  if (!email) {
    return res.status(400).json({
      error: "Patient email is required"
    });
  }

  try {
    const [rows] = await pool.execute(
      `SELECT a.id, a.patient_name, a.patient_email,
              a.patient_phone, a.appointment_date,
              a.appointment_time, a.reason, a.status,
              d.name AS doctor,
              d.specialization,
              dep.name AS department
       FROM appointments a
       JOIN doctors d ON d.id = a.doctor_id
       JOIN departments dep ON dep.id = d.department_id
       WHERE a.patient_email = ?
       ORDER BY a.appointment_date DESC`,
      [email]
    );

    res.json(rows);
  } catch (error) {
    console.error(error.message);
    res.status(500).json({
      error: "Could not load appointments"
    });
  }
});

// CANCEL APPOINTMENT
app.patch("/api/appointments/:id/cancel", async (req, res) => {
  const id = Number(req.params.id);
  const email = String(req.body?.email || "")
    .trim()
    .toLowerCase();

  if (!Number.isInteger(id) || id < 1 || !email) {
    return res.status(400).json({
      error: "Valid appointment ID and email are required"
    });
  }

  try {
    const [result] = await pool.execute(
      `UPDATE appointments
       SET status = 'CANCELLED'
       WHERE id = ?
       AND patient_email = ?
       AND status = 'BOOKED'`,
      [id, email]
    );

    if (!result.affectedRows) {
      return res.status(404).json({
        error: "Active appointment not found"
      });
    }

    res.json({
      message: "Appointment cancelled successfully"
    });
  } catch (error) {
    console.error(error.message);
    res.status(500).json({
      error: "Could not cancel appointment"
    });
  }
});

// GEMINI AI CHAT
app.post("/ai/chat", async (req, res) => {
  try {
    const message = String(req.body?.message || "").trim();

    if (!message) {
      return res.status(400).json({
        error: "Please enter a message"
      });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error: "Gemini API key is not configured"
      });
    }

    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": process.env.GEMINI_API_KEY
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{
              text: "You are APEX AI, the helpful virtual assistant for APEX Care Hospital. Answer politely and clearly. Help users understand hospital services, departments, appointments, and general health information. Never claim to diagnose diseases or replace a qualified doctor. For emergencies, advise the user to contact emergency services or visit the nearest emergency department."
            }]
          },
          contents: [{
            role: "user",
            parts: [{ text: message }]
          }],
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 800
          }
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error("Gemini API error:", data);
      return res.status(502).json({
        error: "AI service is temporarily unavailable"
      });
    }

    const reply = data.candidates?.[0]?.content?.parts
      ?.map(part => part.text || "")
      .join("")
      .trim();

    if (!reply) {
      return res.status(502).json({
        error: "AI could not generate a response"
      });
    }

    res.json({ reply });

  } catch (error) {
    console.error("Gemini chat error:", error.message);
    res.status(500).json({
      error: "Something went wrong with AI chat"
    });
  }
});

// 404 HANDLER
app.use((_req, res) => {
  res.status(404).json({
    error: "Route not found"
  });
});

// START SERVER
app.listen(PORT, "0.0.0.0", () => {
  console.log(`APEX Care Hospital API running on port ${PORT}`);
});
