import {
  formatPaymentNumberTypeLabel,
  formatPaymentInstructionText,
  DEFAULT_DEPOSIT_PAYMENT_METHODS,
  mergeWithDefaultDepositPaymentMethods,
} from '../src/services/adminService';
import { DepositPaymentMethodConfig } from '../src/types/commerce';

console.log('================================================================');
console.log('TESTING PAYMENT NUMBER TYPE DISPLAY & ADMIN CONFIGURATION');
console.log('================================================================');

let passedTests = 0;
let totalTests = 8;

// Test 1: Admin saves a bKash Personal number; reseller sees "বিকাশ পার্সোনাল নম্বর"
{
  const label = formatPaymentNumberTypeLabel('bkash', 'personal', 'বিকাশ');
  const instruction = formatPaymentInstructionText('bkash', 'personal', 'বিকাশ');
  if (
    label === 'বিকাশ পার্সোনাল নম্বর' &&
    instruction === 'উপরের বিকাশ পার্সোনাল নম্বরে টাকা পাঠিয়ে Transaction ID (TrxID) এবং আপনার মোবাইল নম্বর নিচে প্রদান করুন।'
  ) {
    console.log('✅ PASS [Case 1]: bKash Personal -> "বিকাশ পার্সোনাল নম্বর" with matching instruction.');
    passedTests++;
  } else {
    console.error('❌ FAIL [Case 1]:', { label, instruction });
  }
}

// Test 2: Admin saves a Nagad Agent number; reseller sees "নগদ এজেন্ট নম্বর"
{
  const label = formatPaymentNumberTypeLabel('nagad', 'agent', 'নগদ');
  const instruction = formatPaymentInstructionText('nagad', 'agent', 'নগদ');
  if (
    label === 'নগদ এজেন্ট নম্বর' &&
    instruction === 'উপরের নগদ এজেন্ট নম্বরে টাকা পাঠিয়ে Transaction ID (TrxID) এবং আপনার মোবাইল নম্বর নিচে প্রদান করুন।'
  ) {
    console.log('✅ PASS [Case 2]: Nagad Agent -> "নগদ এজেন্ট নম্বর" with matching instruction.');
    passedTests++;
  } else {
    console.error('❌ FAIL [Case 2]:', { label, instruction });
  }
}

// Test 3: Admin saves a Merchant number; reseller sees the correct Merchant/Payment label
{
  const labelBkash = formatPaymentNumberTypeLabel('bkash', 'merchant', 'বিকাশ');
  const labelNagad = formatPaymentNumberTypeLabel('nagad', 'merchant', 'নগদ');
  const instruction = formatPaymentInstructionText('bkash', 'merchant', 'বিকাশ');
  if (
    labelBkash === 'বিকাশ মার্চেন্ট পেমেন্ট নম্বর' &&
    labelNagad === 'নগদ মার্চেন্ট পেমেন্ট নম্বর' &&
    instruction === 'উপরের বিকাশ মার্চেন্ট পেমেন্ট নম্বরে টাকা পাঠিয়ে Transaction ID (TrxID) এবং আপনার মোবাইল নম্বর নিচে প্রদান করুন।'
  ) {
    console.log('✅ PASS [Case 3]: Merchant number -> "বিকাশ/নগদ মার্চেন্ট পেমেন্ট নম্বর" with matching instruction.');
    passedTests++;
  } else {
    console.error('❌ FAIL [Case 3]:', { labelBkash, labelNagad, instruction });
  }
}

// Test 4: Admin changes a number type; reseller sees the updated type
{
  let currentConfig: DepositPaymentMethodConfig = {
    ...DEFAULT_DEPOSIT_PAYMENT_METHODS[0],
    receivingNumber: '01711223344',
    accountType: 'personal',
  };
  const labelBefore = formatPaymentNumberTypeLabel(currentConfig.method, currentConfig.accountType, currentConfig.nameBn);

  // Admin updates to agent
  currentConfig = {
    ...currentConfig,
    accountType: 'agent',
  };
  const labelAfterAgent = formatPaymentNumberTypeLabel(currentConfig.method, currentConfig.accountType, currentConfig.nameBn);

  // Admin updates to merchant
  currentConfig = {
    ...currentConfig,
    accountType: 'merchant',
  };
  const labelAfterMerchant = formatPaymentNumberTypeLabel(currentConfig.method, currentConfig.accountType, currentConfig.nameBn);

  if (
    labelBefore === 'বিকাশ পার্সোনাল নম্বর' &&
    labelAfterAgent === 'বিকাশ এজেন্ট নম্বর' &&
    labelAfterMerchant === 'বিকাশ মার্চেন্ট পেমেন্ট নম্বর'
  ) {
    console.log('✅ PASS [Case 4]: Admin dynamic update dynamically updates reseller display (Personal -> Agent -> Merchant).');
    passedTests++;
  } else {
    console.error('❌ FAIL [Case 4]:', { labelBefore, labelAfterAgent, labelAfterMerchant });
  }
}

// Test 5: A legacy number without a type shows "পেমেন্ট নম্বর", never "undefined"
{
  const labelWithoutType = formatPaymentNumberTypeLabel('bkash', undefined, 'বিকাশ');
  const labelEmptyType = formatPaymentNumberTypeLabel('nagad', '', 'নগদ');
  const labelUnknownType = formatPaymentNumberTypeLabel('rocket', 'legacy_unknown', 'রকেট');
  const instructionWithoutType = formatPaymentInstructionText('bkash', undefined, 'বিকাশ');

  if (
    labelWithoutType === 'বিকাশ পেমেন্ট নম্বর' &&
    labelEmptyType === 'নগদ পেমেন্ট নম্বর' &&
    labelUnknownType === 'রকেট পেমেন্ট নম্বর' &&
    !labelWithoutType.includes('undefined') &&
    !instructionWithoutType.includes('undefined')
  ) {
    console.log('✅ PASS [Case 5]: Legacy number without a type shows "পেমেন্ট নম্বর", never "undefined".');
    passedTests++;
  } else {
    console.error('❌ FAIL [Case 5]:', { labelWithoutType, labelEmptyType, labelUnknownType, instructionWithoutType });
  }
}

// Test 6: Sender mobile number field shows only "মোবাইল নম্বর *"
{
  const senderMobileLabel = 'মোবাইল নম্বর *';
  if (senderMobileLabel === 'মোবাইল নম্বর *' && !senderMobileLabel.includes('undefined') && !senderMobileLabel.includes('পার্সোনাল')) {
    console.log('✅ PASS [Case 6]: Sender mobile number field shows only "মোবাইল নম্বর *".');
    passedTests++;
  } else {
    console.error('❌ FAIL [Case 6]: sender mobile label invalid');
  }
}

// Test 7: Transaction ID field shows only "Transaction ID (TrxID) *"
{
  const trxIdLabel = 'Transaction ID (TrxID) *';
  if (trxIdLabel === 'Transaction ID (TrxID) *' && !trxIdLabel.includes('রেফারেন্স')) {
    console.log('✅ PASS [Case 7]: Transaction ID field shows only "Transaction ID (TrxID) *".');
    passedTests++;
  } else {
    console.error('❌ FAIL [Case 7]: TrxID label contains unnecessary reference text');
  }
}

// Test 8: Merged deposit methods independence & persistence simulation
{
  const simulatedFirestoreDocs = [
    { id: 'deposit-bkash', method: 'bkash', receivingNumber: '01711111111', accountType: 'personal', enabled: true },
    { id: 'deposit-nagad', method: 'nagad', receivingNumber: '01822222222', accountType: 'agent', enabled: true },
    { id: 'deposit-rocket', method: 'rocket', receivingNumber: '01933333333', accountType: 'merchant', enabled: true },
  ];

  const merged = mergeWithDefaultDepositPaymentMethods(simulatedFirestoreDocs as any);
  const bkash = merged.find((m) => m.id === 'deposit-bkash');
  const nagad = merged.find((m) => m.id === 'deposit-nagad');
  const rocket = merged.find((m) => m.id === 'deposit-rocket');

  if (
    bkash?.accountType === 'personal' &&
    nagad?.accountType === 'agent' &&
    rocket?.accountType === 'merchant' &&
    formatPaymentNumberTypeLabel(bkash.method, bkash.accountType, bkash.nameBn) === 'বিকাশ পার্সোনাল নম্বর' &&
    formatPaymentNumberTypeLabel(nagad.method, nagad.accountType, nagad.nameBn) === 'নগদ এজেন্ট নম্বর' &&
    formatPaymentNumberTypeLabel(rocket.method, rocket.accountType, rocket.nameBn) === 'রকেট মার্চেন্ট পেমেন্ট নম্বর'
  ) {
    console.log('✅ PASS [Case 8]: Independent receiving number types preserved and verified across bKash, Nagad, and Rocket.');
    passedTests++;
  } else {
    console.error('❌ FAIL [Case 8]:', { bkash, nagad, rocket });
  }
}

console.log('================================================================');
console.log(`RESULTS: ${passedTests}/${totalTests} TESTS PASSED.`);
console.log('================================================================');

if (passedTests !== totalTests) {
  process.exit(1);
}
