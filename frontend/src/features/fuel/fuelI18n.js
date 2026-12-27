export const FUEL_MOVEMENT_LABELS = {
  OPENING_STOCK_IN: { en: 'Opening Stock', hi: 'प्रारंभिक स्टॉक' },
  PURCHASE_IN: { en: 'Bulk Purchase In', hi: 'थोक खरीद आवक' },
  ISSUE_OUT: { en: 'Issued to Machine', hi: 'मशीन को जारी' },
  PURCHASE_REVERSAL_OUT: { en: 'Purchase Reversal', hi: 'खरीद निरस्तीकरण' },
  ISSUE_REVERSAL_IN: { en: 'Issue Reversal In', hi: 'जारी निरस्तीकरण आवक' },
  ADJUSTMENT_IN: { en: 'Stock Gain', hi: 'स्टॉक वृद्धि' },
  ADJUSTMENT_OUT: { en: 'Shortage / Spillage', hi: 'कमी / रिसाव' },
  SUPPLIER_RETURN_OUT: { en: 'Supplier Return', hi: 'सप्लायर वापसी' },
};

export function getFuelText(isHi) {
  return {
    title: isHi ? 'डीजल एवं ईंधन प्रबंधन' : 'Diesel & Fuel Management',
    subtitle: isHi
      ? 'सीधी पंप रिफ्यूलिंग, वैकल्पिक डिपो टैंक स्टॉक, WAC मूल्यांकन और खपत मिलान।'
      : 'Direct pump refueling, optional depot inventory, WAC valuation, and consumption tracking.',
    operatorTitle: isHi ? 'मेरे डीजल लॉग' : 'My Fuel Logs',
    operatorSubtitle: isHi
      ? 'केवल आपके अधिकृत और सौंपे गए उपकरणों/कार्यों का ईंधन रिकॉर्ड।'
      : 'Fuel entries strictly for your authorized and assigned equipment or jobs.',
    tabs: {
      overview: isHi ? 'ओवरव्यू' : 'Overview',
      logs: isHi ? 'रिफ्यूलिंग लॉग' : 'Refueling Logs',
      purchases: isHi ? 'खरीद एवं भुगतान' : 'Purchases',
      depot: isHi ? 'डिपो टैंक' : 'Depot Tanks',
      suppliers: isHi ? 'सप्लायर (पंप)' : 'Suppliers',
      reports: isHi ? 'खपत रिपोर्ट' : 'Consumption Report',
    },
    actions: {
      directRefuel: isHi ? 'सीधी रिफ्यूलिंग' : 'Direct Refuel',
      depotIssue: isHi ? 'डिपो से जारी करें' : 'Issue from Depot',
      bulkPurchase: isHi ? 'थोक डीजल खरीद' : 'Bulk Purchase',
      addTank: isHi ? 'डिपो टैंक जोड़ें' : 'Add Depot Tank',
      addSupplier: isHi ? 'सप्लायर जोड़ें' : 'Add Supplier',
      adjustStock: isHi ? 'स्टॉक समायोजन' : 'Adjust Stock',
      movements: isHi ? 'स्टॉक मूवमेंट' : 'Movements',
      markPaid: isHi ? 'भुगतान दर्ज करें' : 'Mark Paid',
      reverse: isHi ? 'रिवर्स करें' : 'Reverse',
      cancel: isHi ? 'रद्द करें' : 'Cancel',
      save: isHi ? 'सहेजें' : 'Save',
      deactivate: isHi ? 'निष्क्रिय करें' : 'Deactivate',
      reactivate: isHi ? 'पुनः सक्रिय करें' : 'Reactivate',
      enableDepot: isHi ? 'केंद्रीय डिपो टैंक सक्षम करें' : 'Enable Depot Tank',
    },
    labels: {
      depotStock: isHi ? 'डिपो स्टॉक' : 'Depot Stock',
      inventoryValue: isHi ? 'स्टॉक मूल्य (WAC)' : 'Inventory Value (WAC)',
      totalPurchased: isHi ? 'कुल खरीद मूल्य' : 'Purchased Value',
      cashPaid: isHi ? 'वास्तविक नकद/UPI भुगतान' : 'Actual Cash/UPI Paid',
      unpaidCredit: isHi ? 'बकाया सप्लायर देयता' : 'Unpaid Supplier Credit',
      machineFuelExpense: isHi ? 'मशीन ईंधन व्यय' : 'Machine Fuel Expense',
      issuedToFleet: isHi ? 'उपकरणों को जारी डीजल' : 'Issued to Fleet',
      lowStockAlerts: isHi ? 'कम स्टॉक अलर्ट' : 'Low-Stock Alerts',
      legacyNoticeTitle: isHi ? 'पुराने कार्य अनुमान (डी-डुप्लिकेटेड)' : 'Legacy Job Estimates (Not Double-Counted)',
      legacyNoticeDesc: isHi
        ? 'नीचे दिया गया jobs.diesel_liters केवल पुराना अनुमानित डेटा है। इसे वास्तविक ईंधन लॉग या खर्च में नहीं जोड़ा गया है।'
        : 'Legacy jobs.diesel_liters values are preserved strictly as historical estimates and are never summed with metered fuel logs or financial expense.',
      balanced: isHi ? 'मिलान सही है' : 'Balanced',
      mismatch: isHi ? 'अंतर पाया गया' : 'Variance Detected',
      noDepotTitle: isHi ? 'केंद्रीय डिपो टैंक अभी सक्षम नहीं है' : 'Central Depot Storage Not Enabled',
      noDepotDesc: isHi
        ? 'सीधी पंप रिफ्यूलिंग बिना डिपो टैंक के काम करती है। यदि आप थोक डीजल स्टोर करते हैं तो ओनर एक डिपो टैंक जोड़ सकते हैं।'
        : 'Direct pump refueling works without any depot tank. If you store bulk diesel on-site, the Owner can configure a depot tank.',
      noLogs: isHi ? 'अभी कोई ईंधन लॉग दर्ज नहीं हुआ है।' : 'No fuel logs found for the selected filters.',
      noPurchases: isHi ? 'अभी कोई डीजल खरीद दर्ज नहीं है।' : 'No diesel purchases found for the selected filters.',
      noSuppliers: isHi ? 'अभी कोई पेट्रोल पंप सप्लायर जोड़ा नहीं गया है।' : 'No fuel suppliers configured yet.',
      noConsumption: isHi
        ? 'पर्याप्त फुल-टैंक मीटर रीडिंग उपलब्ध नहीं है।'
        : 'No fuel-consuming equipment records found.',
      insufficientFullTank: isHi
        ? 'माप के लिए 2 फुल-टैंक + मीटर रीडिंग चाहिए'
        : 'Needs 2 full-tank + meter fills',
      fuelNotCostedNote: isHi
        ? 'आपकी भूमिका के लिए वित्तीय दरें और कुल लागत गोपनीय रखी जाती हैं।'
        : 'Unit prices and business expenditure are restricted for your role.',
    },
  };
}
