
CREATE DATABASE IF NOT EXISTS apexhospital;
USE apexhospital;

CREATE TABLE IF NOT EXISTS departments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS doctors (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  department_id INT NOT NULL,
  specialization VARCHAR(120) NOT NULL,
  available BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT fk_doctor_department
    FOREIGN KEY (department_id) REFERENCES departments(id)
);

CREATE TABLE IF NOT EXISTS appointments (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  patient_name VARCHAR(120) NOT NULL,
  patient_email VARCHAR(190) NOT NULL,
  patient_phone VARCHAR(30) NOT NULL,
  doctor_id INT NOT NULL,
  appointment_date DATE NOT NULL,
  appointment_time TIME NOT NULL,
  reason VARCHAR(500),
  status ENUM('BOOKED', 'CANCELLED') NOT NULL DEFAULT 'BOOKED',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_appointment_doctor
    FOREIGN KEY (doctor_id) REFERENCES doctors(id),
  INDEX idx_appointment_date (appointment_date),
  INDEX idx_patient_email (patient_email)
);

INSERT IGNORE INTO departments (id, name) VALUES
(1, 'Cardiology'),
(2, 'Orthopedics'),
(3, 'Dermatology'),
(4, 'Pediatrics');

INSERT INTO doctors (id, name, department_id, specialization, available) VALUES
(1, 'Dr. Ayesha Khan', 1, 'Cardiologist', TRUE),
(2, 'Dr. Rahul Sharma', 2, 'Orthopedic Surgeon', TRUE),
(3, 'Dr. Sana Patel', 3, 'Dermatologist', TRUE),
(4, 'Dr. Imran Shaikh', 4, 'Pediatrician', TRUE)
ON DUPLICATE KEY UPDATE name = VALUES(name);
