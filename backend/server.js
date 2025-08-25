const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const mysql = require('mysql2');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));


const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir);
}


const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    cb(null, Date.now() + '-' + file.originalname);
  }
});
const upload = multer({ storage });


const db = mysql.createConnection({
  host: 'localhost',
  user: 'sheddy',
  password: '**Lugun7', 
  database: 'tphpa'
});

db.connect((err) => {
  if (err) {
    console.error('❌ DB connection error:', err);
  } else {
    console.log('✅ MySQL Connected');
  }
});


app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});


app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  const query = 'SELECT * FROM employees WHERE email = ? AND password = ?';
  db.query(query, [username, password], (err, result) => {
    if (err) {
      return res.status(500).json({ message: 'Server error' });
    }
    if (result.length > 0) {
      return res.status(200).json({ message: 'Login successful' });
    } else {
      return res.status(401).json({ message: 'Invalid email or password' });
    }
  });
});

// Upload advertisement
app.post('/api/advertisements', upload.single('image'), (req, res) => {
  const { title, description, date } = req.body;
  const imagePath = req.file ? req.file.filename : null;

  if (!imagePath) {
    return res.status(400).json({ message: 'Image file is required' });
  }

  const query = 'INSERT INTO advertisements (title, description, date, image) VALUES (?, ?, ?, ?)';
  db.query(query, [title, description, date, imagePath], (err, result) => {
    if (err) {
      console.error('❌ DB Insert Error:', err);
      return res.status(500).json({ message: 'Failed to save advertisement' });
    }
    res.status(201).json({ message: 'Advertisement uploaded successfully', id: result.insertId });
  });
});

app.get('/api/advertisements', (req, res) => {
  const query = 'SELECT * FROM advertisements';
  db.query(query, (err, results) => {
    if (err) {
      console.error('❌ Error fetching advertisements:', err);
      return res.status(500).json({ success: false, error: 'Database error' });
    }

    const adsWithUrls = results.map(ad => ({
      id: ad.id,
      title: ad.title,
      description: ad.description,
      
      imageUrl: ad.image ? `http://localhost:3001/uploads/${ad.image}` : '',
      linkUrl: ad.linkUrl || '#',
      startDate: ad.startDate || '2025-01-01',
      endDate: ad.endDate || '2025-12-31',
      isActive: ad.isActive !== undefined ? ad.isActive : true
    }));

    res.json({ success: true, data: adsWithUrls });
  });
});
app.post('/api/imprest', async (req, res) => {
  try {
    const {
      name,
      employeeId,
      department,
      projectCode,
      amount,
      currency,
      previousBalance,
      purpose,
      dateNeeded,
      settlementDate,
      additionalNotes,
      termsAccepted
    } = req.body;

    const [result] = await pool.query(
      `INSERT INTO imprest_applications (
        name, employee_id, department, project_code, 
        amount, currency, previous_balance, purpose,
        date_needed, settlement_date, additional_notes, terms_accepted, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [
        name, employeeId, department, projectCode,
        amount, currency, previousBalance, purpose,
        dateNeeded, settlementDate, additionalNotes, termsAccepted
      ]
    );

    res.status(201).json({
      success: true,
      message: 'Imprest application submitted',
      reference: `IMP-${result.insertId}`
    });
  } catch (error) {
    console.error('Imprest submission error:', error);
    res.status(500).json({ success: false, message: 'Failed to submit imprest application' });
  }
});
app.post('/api/retirement', upload.array('documents', 5), async (req, res) => {
  try {
    const {
      name,
      employeeId,
      department,
      dob,
      retirementDate,
      retirementType,
      bankName,
      accountNumber,
      branchName,
      termsAccepted
    } = req.body;

    const documentPaths = req.files?.map(file => file.path) || [];

    const [result] = await pool.query(
      `INSERT INTO retirement_applications (
        name, employee_id, department, date_of_birth,
        retirement_date, retirement_type, bank_name,
        account_number, branch_name, documents, terms_accepted, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [
        name, employeeId, department, dob,
        retirementDate, retirementType, bankName,
        accountNumber, branchName, JSON.stringify(documentPaths), termsAccepted
      ]
    );

    res.status(201).json({
      success: true,
      message: 'Retirement application submitted',
      reference: `RET-${result.insertId}`
    });
  } catch (error) {
    console.error('Retirement submission error:', error);
    res.status(500).json({ success: false, message: 'Failed to submit retirement application' });
  }
});
app.post('/api/claims', upload.array('receipts', 10), async (req, res) => {
  try {
    const {
      name,
      employeeId,
      department,
      claimDate,
      bankName,
      accountNumber,
      currency,
      declaration
    } = req.body;

    const expenses = JSON.parse(req.body.expenses);
    const receiptPaths = req.files?.map(file => file.path) || [];

    // Start transaction
    const connection = await pool.getConnection();
    await connection.beginTransaction();

    try {
      // Insert claim header
      const [claimResult] = await connection.query(
        `INSERT INTO claims (
          name, employee_id, department, claim_date,
          bank_name, account_number, currency, declaration, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
        [name, employeeId, department, claimDate, bankName, accountNumber, currency, declaration]
      );

      const claimId = claimResult.insertId;

      // Insert claim items
      for (const [index, expense] of expenses.entries()) {
        await connection.query(
          `INSERT INTO claim_items (
            claim_id, expense_date, description, category, amount, receipt_path
          ) VALUES (?, ?, ?, ?, ?, ?)`,
          [
            claimId,
            expense.date,
            expense.description,
            expense.category,
            expense.amount,
            receiptPaths[index] || null
          ]
        );
      }

      await connection.commit();
      res.status(201).json({
        success: true,
        message: 'Claim submitted successfully',
        reference: `CLM-${claimId}`,
        totalAmount: expenses.reduce((sum, e) => sum + parseFloat(e.amount), 0)
      });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error('Claim submission error:', error);
    res.status(500).json({ success: false, message: 'Failed to submit claim' });
  }
});


app.use('/uploads', express.static(uploadDir));


const PORT = 3001;
app.listen(PORT, () => {
  console.log(`✅ Server running at http://localhost:${PORT}`);
});
