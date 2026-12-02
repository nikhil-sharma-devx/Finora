import { notificationText, parseNotification, paymentFingerprint } from '../parse-notification';

describe('parseNotification: debits', () => {
  it('reads a bank UPI debit with a VPA', () => {
    expect(parseNotification('Rs.590.00 debited from A/c XX1234 on 28-11-26 to VPA 9876543210@ybl (UPI Ref 412345678901)')).toEqual({
      kind: 'expense',
      amountMinor: 59000,
      payee: null,
      upiId: '9876543210@ybl',
      accountHint: '1234',
      reference: '412345678901',
    });
  });

  it('reads SBI, which leaves out the currency', () => {
    const p = parseNotification(
      'Dear UPI user A/C X1234 debited by 590.0 on date 28Nov26 trf to RAMESH KUMAR Refno 412345678901. If not u? call 1800111109. -SBI',
    );
    expect(p).toMatchObject({ kind: 'expense', amountMinor: 59000, payee: 'RAMESH KUMAR', accountHint: '1234', reference: '412345678901' });
  });

  it('reads the HDFC multi-line UPI format', () => {
    const p = parseNotification(
      'Sent Rs.590.00\nFrom HDFC Bank A/C *1234\nTo RAMESH KUMAR\nOn 28/11/26\nRef 412345678901\nNot You?\nCall 18002586161/SMS BLOCK UPI to 7308080808',
    );
    expect(p).toMatchObject({ kind: 'expense', amountMinor: 59000, payee: 'RAMESH KUMAR', accountHint: '1234', reference: '412345678901' });
  });

  it('reads ICICI, which also says the payee was credited', () => {
    const p = parseNotification(
      'ICICI Bank Acct XX234 debited for Rs 590.00 on 28-Nov-26; RAMESH KUMAR credited. UPI:412345678901. Call 18002662 for dispute. SMS BLOCK 234 to 9215676766.',
    );
    expect(p).toMatchObject({ kind: 'expense', amountMinor: 59000, payee: 'RAMESH KUMAR', accountHint: '234', reference: '412345678901' });
  });

  it('reads Axis with a UPI narration', () => {
    const p = parseNotification(
      'INR 590.00 debited\nA/c no. XX1234\n28-11-26, 10:15:01\nUPI/P2A/412345678901/RAMESH KUMAR\nNot you? SMS BLOCKUPI Cust ID to 919951860002\nAxis Bank',
    );
    expect(p).toMatchObject({ kind: 'expense', amountMinor: 59000, payee: 'RAMESH KUMAR', accountHint: '1234' });
  });

  it('reads Kotak with only a UPI ID', () => {
    const p = parseNotification('Sent Rs.590.00 from Kotak Bank AC X1234 to 9876543210@ybl on 28-11-26.UPI Ref 412345678901. Not you, https://kotak.com/KBANKT/Fraud');
    expect(p).toMatchObject({ kind: 'expense', amountMinor: 59000, payee: null, upiId: '9876543210@ybl', accountHint: '1234' });
  });

  it('reads Google Pay and PhonePe notifications', () => {
    expect(parseNotification('You paid ₹10 to Ramesh')).toMatchObject({ kind: 'expense', amountMinor: 1000, payee: 'Ramesh' });
    expect(parseNotification('Paid ₹500 to Sharma Vegetables')).toMatchObject({ kind: 'expense', amountMinor: 50000, payee: 'Sharma Vegetables' });
    expect(parseNotification('₹1,250.50 paid to Swiggy successfully')).toMatchObject({ amountMinor: 125050, payee: 'Swiggy' });
  });

  it('reads Paytm', () => {
    expect(parseNotification('Paid Rs.200 to Ramesh Kumar from Paytm Balance')).toMatchObject({ kind: 'expense', amountMinor: 20000, payee: 'Ramesh Kumar' });
    expect(parseNotification('Rs.80 sent to paytmqr2810050501@paytm')).toMatchObject({ amountMinor: 8000, upiId: 'paytmqr2810050501@paytm', payee: null });
  });

  it('reads credit and debit card spends with the merchant', () => {
    expect(parseNotification('Rs 1,499.00 spent on card XX1234 at AMAZON on 2026-11-28. Avl Limit: Rs 85,000')).toMatchObject({
      kind: 'expense',
      amountMinor: 149900,
      payee: 'AMAZON',
      accountHint: '1234',
    });
    expect(parseNotification('INR 500.00 spent using ICICI Bank Card XX1234 on 28-Nov-26 on AMAZON. Avl Limit: INR 1,00,000.00')).toMatchObject({
      amountMinor: 50000,
      payee: 'AMAZON',
      accountHint: '1234',
    });
    expect(parseNotification('Your HDFC Bank Credit Card ending 4321 has been used for a transaction of INR 750 at ZOMATO')).toMatchObject({
      kind: 'expense',
      amountMinor: 75000,
      payee: 'ZOMATO',
      accountHint: '4321',
    });
    expect(parseNotification('Txn of INR 320.00 done on HDFC Bank Card x9876 at UBER INDIA on 28-11-26')).toMatchObject({ amountMinor: 32000, payee: 'UBER INDIA', accountHint: '9876' });
  });

  it('reads an ATM withdrawal', () => {
    expect(parseNotification('Rs 2,000 withdrawn from A/c XX1234 at ATM on 28-11-26. Avl Bal Rs 10,000')).toMatchObject({ kind: 'expense', amountMinor: 200000, payee: 'ATM' });
  });

  it('skips the balance and takes the payment amount', () => {
    expect(parseNotification('Avl Bal Rs 10,000.00. Rs 250 debited from A/c XX1234 to VPA chai@ybl')?.amountMinor).toBe(25000);
  });

  it('handles ₹ with lakh commas, paise and "/-"', () => {
    expect(parseNotification('₹1,25,000.50 debited from a/c XX1234')?.amountMinor).toBe(12500050);
    expect(parseNotification('Rs 500/- debited from a/c XX1234')?.amountMinor).toBe(50000);
    expect(parseNotification('INR590 debited from a/c XX1234')?.amountMinor).toBe(59000);
  });

  it('counts a completed CRED or Amazon Pay payment', () => {
    expect(parseNotification('Payment of ₹5,000 to HDFC Credit Card successful')).toMatchObject({ kind: 'expense', amountMinor: 500000, payee: 'HDFC Credit Card' });
    expect(parseNotification('Payment successful. ₹349 paid to Airtel')).toMatchObject({ kind: 'expense', amountMinor: 34900 });
  });

  it('counts an autopay that actually went through', () => {
    expect(parseNotification('Rs 199 debited from A/c XX1234 via UPI autopay to Netflix')).toMatchObject({ kind: 'expense', amountMinor: 19900 });
  });
});

describe('parseNotification: credits', () => {
  it('reads bank credits', () => {
    expect(
      parseNotification('Money Received - INR 500.00 in HDFC Bank A/c xx1234 on 28-11-26 by A/c linked to VPA 9876543210@ybl (UPI Ref No 412345678901)'),
    ).toMatchObject({ kind: 'income', amountMinor: 50000, upiId: '9876543210@ybl', accountHint: '1234', reference: '412345678901' });
    expect(parseNotification('Dear Customer, Acct XX234 is credited with Rs 500.00 on 28-Nov-26 from RAMESH. UPI:412345678901')).toMatchObject({
      kind: 'income',
      payee: 'RAMESH',
      accountHint: '234',
    });
    expect(parseNotification('Dear SBI User, your A/c X1234-credited by Rs.500 on 28Nov26 transfer from RAMESH KUMAR Ref No 412345678901 -SBI')).toMatchObject({
      kind: 'income',
      amountMinor: 50000,
      payee: 'RAMESH KUMAR',
      accountHint: '1234',
    });
    expect(parseNotification('Received Rs.500 in your Kotak Bank AC X1234 from 9876543210@ybl on 28-11-26.UPI Ref:412345678901.')).toMatchObject({
      kind: 'income',
      upiId: '9876543210@ybl',
      payee: null,
    });
  });

  it('reads UPI app credits', () => {
    expect(parseNotification('Received ₹500 from Ramesh')).toMatchObject({ kind: 'income', amountMinor: 50000, payee: 'Ramesh' });
    expect(parseNotification('Ramesh Kumar paid you ₹500')).toMatchObject({ kind: 'income', amountMinor: 50000, payee: 'Ramesh Kumar' });
    expect(parseNotification(notificationText('Ramesh Kumar', 'Sent you ₹250'))).toMatchObject({ kind: 'income', amountMinor: 25000 });
  });

  it('reads refunds and real cashback', () => {
    expect(parseNotification('Refund of Rs 299 credited to your a/c XX1234 for your Amazon order')).toMatchObject({ kind: 'income', amountMinor: 29900 });
    expect(parseNotification('Order cancelled. Refund of ₹450 has been processed to your card XX1234')).toMatchObject({ kind: 'income', amountMinor: 45000 });
    expect(parseNotification('Cashback of ₹10 credited to your Paytm wallet')).toMatchObject({ kind: 'income', amountMinor: 1000 });
  });
});

describe('parseNotification: not payments', () => {
  const ignored: [string, string][] = [
    ['payment request', 'Ramesh has requested ₹500 from you'],
    ['request in app', 'Requested ₹500 from Ramesh'],
    ['collect request', 'Collect request of Rs 500 from merchant@ybl. Approve in your UPI app'],
    ['money you were asked for', 'Ramesh is asking for ₹200 for dinner'],
    ['reminder', 'Reminder: pay ₹200 to Ramesh'],
    ['pay now', 'Electricity bill ₹1,240. Pay now on PhonePe'],
    ['failed', 'Payment of ₹500 to Ramesh failed. Money will be refunded if debited'],
    ['declined', 'Your transaction of Rs 2,000 at AMAZON on card XX1234 was declined'],
    ['unsuccessful', 'UPI transaction of Rs.300 to swiggy@ybl was unsuccessful'],
    ['pending', 'Payment of ₹500 to Ramesh is pending'],
    ['initiated refund', 'Refund of ₹299 initiated for your order'],
    ['future debit', 'Rs 199 will be debited from your a/c XX1234 on 01-12-26 for Netflix'],
    ['future credit', 'Your refund of ₹299 will be credited in 5-7 days'],
    ['OTP', 'OTP for txn of Rs 500 at AMAZON on card XX1234 is 123456. Do not share'],
    ['OTP words', '482913 is your one time password to pay Rs.500. Valid 5 mins'],
    ['offer', 'Get flat ₹100 cashback on your first bill payment! Use code BILL100'],
    ['percent off', 'Paid ₹0 on delivery? Enjoy 20% off on orders above ₹199'],
    ['pre-approved loan', 'You have a pre-approved loan of Rs 5,00,000. Credited instantly!'],
    ['win', 'Win up to ₹1,000 rewards when you pay with UPI'],
    ['autopay set up', 'AutoPay of ₹199 set up for Netflix on Google Pay'],
    ['mandate created', 'UPI mandate created successfully for Rs 999 for Hotstar'],
    ['autopay upcoming', 'Your autopay of Rs 649 for Spotify is scheduled for 01-12-26'],
    ['bill due', 'Your HDFC Credit Card bill of Rs 12,340 is due on 05-12-26'],
    ['minimum due', 'Card XX1234: Total due Rs 12,340, minimum due Rs 620'],
    ['statement', 'Statement generated for card XX1234. Total amount Rs 12,340'],
    ['bill generated', 'Your electricity bill of ₹1,240 has been generated'],
    ['balance alert', 'Available balance in A/c XX1234 is Rs 10,000.00 as on 28-11-26'],
    ['no amount', 'Your account XX1234 was debited'],
    ['personal SMS', 'Bro send me the Goa photos'],
  ];

  it.each(ignored)('ignores %s', (_label, text) => {
    expect(parseNotification(text)).toBeNull();
  });

  it('rejects zero and absurd amounts', () => {
    expect(parseNotification('Rs 0.00 debited from a/c XX1234')).toBeNull();
    expect(parseNotification('Rs 99,99,99,999 debited from a/c XX1234')).toBeNull();
  });
});

describe('parseNotification: screenshots', () => {
  it('reads a Google Pay success screen', () => {
    const ocr = '₹500\nPaid to Ramesh Kumar\nCompleted\n28 Nov 2026, 10:15 am\nUPI transaction ID\n412345678901\nTo: RAMESH KUMAR\nGoogle Pay • 9876543210@okaxis\nFrom: HDFC BANK 1234';
    expect(parseNotification(ocr, { screenshot: true })).toMatchObject({
      kind: 'expense',
      amountMinor: 50000,
      payee: 'Ramesh Kumar',
      upiId: '9876543210@okaxis',
      accountHint: '1234',
      reference: '412345678901',
    });
  });

  it('reads a PhonePe screen where OCR lost the ₹ sign', () => {
    const ocr = 'Transaction Successful\n10:15 am on 28 Nov 2026\nPaid to\nRamesh Kumar\n500\n9876543210@ybl\nTransaction ID\nT2611281015123456';
    expect(parseNotification(ocr, { screenshot: true })).toMatchObject({ kind: 'expense', amountMinor: 50000, payee: 'Ramesh Kumar' });
    // Outside screenshot mode a bare number is not trusted.
    expect(parseNotification(ocr)).toBeNull();
  });
});

describe('helpers', () => {
  it('joins a title and body once', () => {
    expect(notificationText('HDFC Bank', 'Rs 5 debited')).toBe('HDFC Bank\nRs 5 debited');
    expect(notificationText('', 'Rs 5 debited')).toBe('Rs 5 debited');
    expect(notificationText('Rs 5 debited', 'Rs 5 debited from a/c')).toBe('Rs 5 debited from a/c');
  });

  it('fingerprints by direction and amount', () => {
    expect(paymentFingerprint({ kind: 'expense', amountMinor: 59000 })).toBe('expense:59000');
    expect(paymentFingerprint({ kind: 'income', amountMinor: 59000 })).not.toBe(paymentFingerprint({ kind: 'expense', amountMinor: 59000 }));
  });
});
