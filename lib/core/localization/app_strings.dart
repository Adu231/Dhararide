import 'package:flutter/material.dart';
import '../../data/models/enums.dart';

class AppStrings {
  final AppLanguage language;
  AppStrings(this.language);

  bool get isMr => language == AppLanguage.marathi;

  // App & Branding
  String get appName => 'DharRide';
  String get appTagline => isMr ? 'तुमची राइड, तुमच्या पसंतीची.' : 'Your Ride. Your Way.';
  String get appSubtagline => isMr ? 'धाराशिवचे स्थानिक ऑटो-रिक्षा बुकिंग नेटवर्क' : "Dharashiv's Local Auto-Rickshaw Booking Network";
  String get targetCity => 'Dharashiv';

  // Onboarding
  String get onboardingTitle1 => isMr ? 'जवळपास ऑटो शोधा' : 'Find an Auto Nearby';
  String get onboardingDesc1 => isMr ? 'धाराशिव शहरात कुठेही एका टॅपवर जवळच्या ऑटो-रिक्षांशी थेट कनेक्ट व्हा.' : 'Connect directly with auto-rickshaws anywhere in Dharashiv city with a single tap.';
  String get onboardingTitle2 => isMr ? 'चालकाशी थेट संपर्क' : 'Connect directly with Driver';
  String get onboardingDesc2 => isMr ? 'मध्यस्थ नाही, कमिशन नाही. तुमच्या चालकाला थेट कॉल करा आणि संवाद साधा.' : 'No middleman, no commission fees. Call your driver and coordinate directly.';
  String get onboardingTitle3 => isMr ? 'तुमच्या आवडीने प्रवास करा' : 'Ride Your Way';
  String get onboardingDesc3 => isMr ? 'ग्राहक आणि चालक यांच्यात परस्पर भाडे ठरवा. रोख किंवा UPI द्वारे पेमेंट करा.' : 'Mutual fare agreement between customer and driver. Pay via Cash or UPI.';
  String get skip => isMr ? 'वगळा' : 'Skip';
  String get next => isMr ? 'पुढे' : 'Next';
  String get getStarted => isMr ? 'सुरवात करा' : 'Get Started';

  // Auth & General
  String get login => isMr ? 'लॉग इन करा' : 'Log In';
  String get register => isMr ? 'नोंदणी करा' : 'Register';
  String get logout => isMr ? 'लॉग आउट' : 'Log Out';
  String get save => isMr ? 'जतन करा' : 'Save';
  String get cancel => isMr ? 'रद्द करा' : 'Cancel';
  String get confirm => isMr ? 'निश्चित करा' : 'Confirm';
  String get submit => isMr ? 'सबमिट करा' : 'Submit';
  String get back => isMr ? 'मागे' : 'Back';
  String get accept => isMr ? 'स्वीकारा' : 'Accept';
  String get reject => isMr ? 'नाकारा' : 'Reject';
  String get call => isMr ? 'कॉल करा' : 'Call';
  String get callCustomer => isMr ? 'ग्राहकाला कॉल करा' : 'Call Customer';
  String get callDriver => isMr ? 'चालकाला कॉल करा' : 'Call Driver';
  String get viewLocation => isMr ? 'स्थान पहा' : 'View Location';
  String get openInGoogleMaps => isMr ? 'गूगल मॅप्समध्ये उघडा' : 'Open in Google Maps';
  String get startRide => isMr ? 'प्रवास सुरू करा' : 'Start Ride';
  String get completeRide => isMr ? 'प्रवास पूर्ण करा' : 'Complete Ride';
  String get payViaUpi => isMr ? 'UPI द्वारे पैसे द्या' : 'Pay via UPI';
  String get showQr => isMr ? 'QR कोड दाखवा' : 'Show QR Code';
  String get iHavePaid => isMr ? 'मी पैसे दिले आहेत' : 'I Have Paid';
  String get paymentReceived => isMr ? 'पैसे मिळाले' : 'Payment Received';
  String get rateDriver => isMr ? 'चालकाला रेटिंग द्या' : 'Rate Driver';
  String get close => isMr ? 'बंद करा' : 'Close';

  // Form Fields
  String get roleCustomer => isMr ? 'ग्राहक' : 'Customer';
  String get roleDriver => isMr ? 'चालक' : 'Driver';
  String get roleAdmin => isMr ? 'प्रशासक' : 'Admin';
  String get cancelRide => isMr ? 'प्रवास रद्द करा' : 'Cancel Ride';

  String get selectRole => isMr ? 'खात्याची भूमिका निवडा' : 'Select Account Role';
  String get fullName => isMr ? 'पूर्ण नाव' : 'Full Name';
  String get mobileNumber => isMr ? 'मोबाईल नंबर' : 'Mobile Phone Number';
  String get emailOptional => isMr ? 'ईमेल (ऐच्छिक)' : 'Email Address (Optional)';
  String get password => isMr ? 'पासवर्ड' : 'Password';
  String get autoNumber => isMr ? 'ऑटो गाडी नंबर' : 'Auto Vehicle Number';
  String get upiId => 'UPI ID';
  String get driverRegistrationTitle => isMr ? 'चालक नोंदणी' : 'Driver Registration';
  String get driverRegistrationSub => isMr ? 'धाराशिव स्थानिक ०% कमिशन ऑटो नेटवर्क' : "Dharashiv's 0% Commission Auto Network";
  String get vehicleNumberManual => isMr ? 'वाहन नोंदणी क्रमांक' : 'Vehicle Registration Number';
  String get upiIdOptional => isMr ? 'UPI ID (ऐच्छिक)' : 'UPI ID (Optional)';
  String get otpVerified => isMr ? 'OTP सत्यापित' : 'OTP Verified';
  String get verifyOtp => isMr ? 'OTP सत्यापित करा' : 'Verify OTP';
  String get verify => isMr ? 'सत्यापित करा' : 'Verify';
  String get enterOtpPrompt => isMr ? 'नोंदणीसाठी मोबाईल OTP प्रविष्ट करा' : 'Enter mobile OTP for verification';
  String get otpCodeLabel => isMr ? '६-अक्षरी OTP कोड' : '6-letter OTP Code';
  String get confirmOtp => isMr ? 'OTP खात्री करा' : 'Confirm OTP';
  String get requiredDocumentsTitle => isMr ? 'आवश्यक पडताळणी कागदपत्रे (६)' : 'Required Verification Documents (6)';
  String get camera => isMr ? 'कॅमेरा' : 'Camera';
  String get gallery => isMr ? 'गॅलरी' : 'Gallery';
  String get replace => isMr ? 'बदला' : 'Replace';
  String get remove => isMr ? 'हटवा' : 'Remove';
  String get preview => isMr ? 'पहा' : 'Preview';
  String get uploaded => isMr ? 'अपलोड झाले' : 'Uploaded';
  String get requiredField => isMr ? '* आवश्यक' : '* Required';
  String get docSelectedStatus => isMr ? 'निवडलेले' : 'Selected';
  String get docUploadingStatus => isMr ? 'अपलोड होत आहे...' : 'Uploading...';
  String get docAwaitingVerification =>
      isMr ? 'पडताळणी प्रलंबित' : 'Awaiting Verification';
  String get docLocalPreviewStaged =>
      isMr ? 'पूर्वावलोकन तयार (डेव्ह)' : 'Preview Staged (Dev)';
  String get docUploadFailedStatus => isMr ? 'अपलोड अयशस्वी' : 'Upload Failed';
  String get docRetryAvailableStatus =>
      isMr ? 'पुन्हा प्रयत्न करा' : 'Retry Available';
  String get retryUpload => isMr ? 'पुन्हा अपलोड करा' : 'Retry Upload';
  String get cancelUpload => isMr ? 'अपलोड रद्द करा' : 'Cancel';
  String get kycBackendUnavailableError => isMr
      ? 'KYC पडताळणी सेवा अद्याप सर्व्हरशी जोडलेली नाही.'
      : 'KYC verification backend is not configured yet.';
  String get documentConsentTitle => isMr ? 'कागदपत्रे सादर करणे आणि पडताळणी संमती' : 'Document Submission & Verification Consent';
  String get documentConsentBody => isMr
      ? 'मी याद्वारे DharRide प्लॅटफॉर्मवर चालक ओळख पडताळणी, वाहन पडताळणी आणि सुरक्षिततेच्या कारणांसाठी माझ्याद्वारे दिलेली सर्व कागदपत्रे आणि माहिती स्वेच्छेने सादर करण्यास व शेअर करण्यास संमती देतो/देते.\n\nमी खात्री देतो/देते की माझ्याद्वारे सादर केलेली माहिती आणि कागदपत्रे अस्सल आणि अचूक आहेत. DharRide च्या गोपनीयता धोरणानुसार (Privacy Policy) त्यांच्या सुरक्षित प्रक्रिया आणि साठवणुकीस माझी संमती आहे.'
      : 'I voluntarily agree to submit and share all the documents and information provided by me for driver identity verification, vehicle verification and safety purposes on the DharRide platform.\n\nI confirm that the information and documents submitted by me are genuine and accurate. I agree to their secure processing and storage in accordance with the DharRide Privacy Policy.';
  String get documentConsentCheckbox => isMr
      ? 'मी वरील माहिती वाचली व समजून घेतली असून या अटींना माझी स्वेच्छेने संमती आहे.'
      : 'I have read and understood the above information and voluntarily agree to these terms.';
  String get pleaseAcceptDocumentConsent => isMr
      ? 'कृपया पुढे जाण्यासाठी कागदपत्रे सादर करण्याच्या अटी स्वीकारा.'
      : 'Please accept the document submission and verification terms to proceed.';
  String get submitForVerification => isMr ? 'पडताळणीसाठी सबमिट करा' : 'Submit for Verification';
  String get submissionSuccess => isMr ? 'चालक नोंदणी आणि ६ कागदपत्रे यशस्वीरीत्या सबमिट झाली! पडताळणी प्रलंबित.' : 'Driver registration and 6 documents submitted successfully! Under admin verification.';
  String get pleaseUploadAllDocs => isMr ? 'कृपया सर्व ६ आवश्यक कागदपत्रे अपलोड करा व कागदपत्र संमती स्वीकारा.' : 'Please upload all 6 required documents and accept document consent.';
  String get becomeDriver => isMr ? 'धाराशिवमध्ये ऑटो चालक बना' : 'Become a DharRide Driver';
  String get becomeDriverSubtitle => isMr ? '०% कमिशन, थेट प्रवाशांचे कॉल्स आणि दररोज थेट १००% कमाई!' : '0% platform commission, direct passenger calls & instant direct earnings!';
  String get applyAsDriver => isMr ? 'चालक म्हणून अर्ज करा' : 'Apply as Driver';
  String get welcomeToDharRide => isMr ? 'DharRide मध्ये आपले स्वागत आहे' : 'Welcome to DharRide';
  String get enterMobilePrompt => isMr ? 'सुरू करण्यासाठी तुमचा मोबाईल नंबर प्रविष्ट करा' : 'Enter your mobile number to get started';
  String get continueText => isMr ? 'पुढे चालू ठेवा' : 'Continue';
  String get enterOtpTitle => isMr ? 'OTP पडताळणी' : 'OTP Verification';
  String get otpSentToNotice => isMr ? 'या नंबरवर OTP पाठवला आहे' : 'Enter 6-letter OTP sent to';
  String get verifyAndContinue => isMr ? 'पडताळणी करा आणि पुढे जा' : 'Verify & Continue';
  String get resendOtpText => isMr ? 'OTP पुन्हा पाठवा' : 'Resend OTP';
  String resendOtpIn(int seconds) =>
      isMr ? 'OTP पुन्हा पाठवा (${seconds}s)' : 'Resend OTP (${seconds}s)';
  String get invalidOtpFormatError =>
      isMr ? 'कृपया वैध ६-अक्षरी OTP (A-Z) प्रविष्ट करा' : 'Please enter a valid 6-letter OTP (A-Z)';
  String get otpExpiredError => isMr
      ? 'OTP ची मुदत संपली आहे. कृपया नवीन OTP पुन्हा पाठवा.'
      : 'OTP has expired. Please request a new OTP.';
  String get otpExpiredBadge => isMr ? 'मुदत संपली' : 'Expired';
  String otpExpiresIn(String formatted) =>
      isMr ? 'मुदत शिल्लक: $formatted' : 'Expires in $formatted';
  String incorrectOtpAttemptsRemaining(int remaining) => isMr
      ? 'चुकीचा OTP. आणखी $remaining प्रयत्न शिल्लक आहेत.'
      : 'Incorrect OTP. $remaining attempt(s) remaining.';
  String get otpRetryLimitExhaustedError => isMr
      ? 'OTP प्रयत्नांची कमाल मर्यादा संपली आहे. कृपया नवीन OTP मागवा.'
      : 'Maximum OTP attempts reached. Please resend a new OTP.';
  String get sendingOtpToNotice =>
      isMr ? 'या नंबरवर OTP पाठवत आहे' : 'Sending OTP to';
  String get otpSendFailedError => isMr
      ? 'OTP पाठवता आला नाही. कृपया पुन्हा प्रयत्न करा.'
      : 'Unable to send OTP right now. Please try again.';
  String get otpNetworkError => isMr
      ? 'OTP पडताळणीदरम्यान नेटवर्क त्रुटी आली. कृपया इंटरनेट तपासा आणि पुन्हा प्रयत्न करा.'
      : 'Network error during OTP verification. Please check your connection and try again.';
  String get otpVerificationUnavailableTitle =>
      isMr ? 'पडताळणी सेवा उपलब्ध नाही' : 'Verification Service Unavailable';
  String get otpVerificationUnavailableError => isMr
      ? 'बॅकएंड SMS पडताळणी सेवा जोडली जात नाही तोपर्यंत नोंदणी OTP पडताळणी उपलब्ध नाही.'
      : 'OTP verification is currently unavailable until the backend SMS verification service is connected.';
  String get retrySendOtpText =>
      isMr ? 'OTP पुन्हा पाठवण्याचा प्रयत्न करा' : 'Retry Sending OTP';
  String get verifyPhoneBeforeSubmitError => isMr
      ? 'कृपया सबमिट करण्यापूर्वी तुमचा मोबाईल नंबर OTP द्वारे सत्यापित करा.'
      : 'Please verify your mobile number via OTP before submitting.';
  String get enterFullNameOfficialError => isMr
      ? 'कृपया अधिकृत कागदपत्रांनुसार तुमचे पूर्ण नाव प्रविष्ट करा.'
      : 'Please enter your full name as per official documents.';
  String get enterCompleteVehicleNumberError => isMr
      ? 'कृपया संपूर्ण वाहन नोंदणी क्रमांक प्रविष्ट करा.'
      : 'Please enter a complete vehicle registration number.';
  String get verifyingOtpText =>
      isMr ? 'पडताळणी सुरू आहे...' : 'Verifying...';
  String get closeText => isMr ? 'बंद करा' : 'Close';
  String get changeMobileText => isMr ? 'नंबर बदला' : 'Change Number';
  String get completeCustomerProfile => isMr ? 'प्रोफाईल पूर्ण करा' : 'Complete Your Profile';
  String get completeProfileSubtitle => isMr ? 'प्रवास सुरू करण्यासाठी तुमचे नाव आणि भाषा निवडा' : 'Enter your name and language preference to start riding';
  String get preferredLanguagePrompt => isMr ? 'पसंतीची भाषा निवडा' : 'Select Preferred Language';
  String get getStartedText => isMr ? 'प्रवास सुरू करा' : 'Get Started';
  String get preverifiedMobileBadge => isMr ? 'सत्यापित मोबाईल' : 'Verified Mobile';
  String get invalidMobileError => isMr ? 'कृपया वैध १०-अंकी मोबाईल नंबर प्रविष्ट करा' : 'Please enter a valid 10-digit mobile number';
  String get loginDemoHint => isMr ? 'लॉग इन (खालील खात्यावर टॅप करा)' : 'Quick Login (tap an account below)';
  String get demoCustomerBtn => isMr ? 'ग्राहक' : 'Customer';
  String get demoDriverBtn => isMr ? 'चालक' : 'Driver';
  String get demoAdminBtn => isMr ? 'ॲडमिन' : 'Admin';

  // Customer Booking & Ride Tracking
  String get greetingHello => isMr ? 'नमस्कार,' : 'Hello,';
  String get whereToGo => isMr ? 'तुम्हाला कुठे जायचे आहे?' : 'Where do you want to go?';
  String get pickupLocation => isMr ? 'पिकअप स्थान' : 'Pickup Location';
  String get destinationLocation => isMr ? 'गंतव्य स्थान (ड्रॉप)' : 'Destination (Drop)';
  String get bookAuto => isMr ? 'ऑटो बुक करा' : 'Book Auto';
  String get popularPlaces => isMr ? 'धाराशिवमधील प्रसिद्ध ठिकाणे' : 'Popular Places in Dharashiv';
  String get recentlyVisitedPlaces => isMr ? 'अलीकडे भेट दिलेली ठिकाणे' : 'Recently Visited Places';
  String get suggestedFare => isMr ? 'अंदाजित भाडे' : 'Suggested Fare';
  String get finalFare => isMr ? 'अंतिम ठरलेले भाडे' : 'Final Agreed Fare';
  String get mutualFareNote => isMr ? 'अंतिम भाडे ग्राहक आणि चालक यांच्यात आपापसात ठरवता येते.' : 'Final fare can be mutually agreed between customer and driver.';
  String get noCommissionNote => isMr ? '0% कमिशन प्लॅटफॉर्म - थेट चालकाला पैसे द्या.' : '0% commission platform - 100% fare goes to the driver.';
  String get passengersCountLabel => isMr ? 'प्रवासी संख्या (किती जण आहात?)' : 'Number of Passengers';
  String get passengerSingular => isMr ? 'प्रवासी' : 'Passenger';
  String get passengerPlural => isMr ? 'प्रवासी' : 'Passengers';
  String get searchPlaces => isMr ? 'धाराशिवमधील ठिकाण शोधा...' : 'Search landmarks in Dharashiv...';
  String get useCurrentLocation => isMr ? 'सध्याचे स्थान वापरा' : 'Use Current Location';
  String get swapLocations => isMr ? 'स्थान बदला' : 'Swap Locations';
  String get locationPermissionDisabled => isMr ? 'स्थान परवानगी बंद आहे • चालू करा' : 'Location permission disabled • Tap to enable';
  String get directToDriver => isMr ? '१००% रक्कम चालकाला' : '100% to Driver';

  // Where is my driver & Navigation
  String get whereIsMyDriver => isMr ? 'माझा ड्रायव्हर कुठे आहे?' : 'Where is my driver?';
  String get driverLocationUnavailable => isMr ? 'चालकाचे थेट स्थान अद्याप उपलब्ध नाही' : 'Driver location is not available yet';
  String get driverLocationUnavailableDesc => isMr
      ? 'चालक लवकरच पिकअप स्थानावर पोहोचेल. तुम्ही चालकाला थेट कॉल करू शकता किंवा पिकअप पत्ता पाहू शकता.'
      : 'Driver will arrive at pickup shortly. You can call the driver directly or view pickup location.';
  String get navigateToPickup => isMr ? 'पिकअप स्थानाकडे नेव्हिगेट करा' : 'Navigate to Pickup';
  String get navigateToDestination => isMr ? 'ड्रॉप स्थानाकडे नेव्हिगेट करा' : 'Navigate to Drop';
  String get estimatedFare => isMr ? 'अंदाजित भाडे' : 'Estimated Fare';
  String get reviewBooking => isMr ? 'राइड आढावा आणि खात्री' : 'Review & Confirm Ride';
  String get confirmBooking => isMr ? 'ऑटो बुक करा' : 'Confirm & Request Auto';
  String get openLocationSettings => isMr ? 'लोकेशन सेटिंग उघडा' : 'Open Location Settings';
  String get openAppSettings => isMr ? 'ॲप सेटिंग उघडा' : 'Open App Settings';
  String get gpsDisabledTitle => isMr ? 'GPS बंद आहे' : 'GPS Turned Off';
  String get gpsDisabledDesc => isMr ? 'तुमच्या फोनचे GPS बंद आहे. कृपया चालू करा.' : 'Device location is turned off. Please turn on GPS.';
  String get searchingPlaces => isMr ? 'ठिकाणे शोधत आहोत...' : 'Searching places...';
  String get retryRouting => isMr ? 'मार्ग पुन्हा मोजा' : 'Retry Route';
  String get roadDistance => isMr ? 'रस्त्यावरील अंतर' : 'Road Distance';
  String get measuringRoadDistance => isMr ? 'रस्त्यावरील मार्ग मोजत आहोत...' : 'Calculating road route...';
  String get offlineRouteEstimate => isMr ? 'ऑफलाइन अंदाजित मार्ग' : 'Offline Route Estimate';

  // Ride Statuses
  String get statusSearching => isMr ? 'ऑटो शोधत आहोत...' : 'Searching for Auto...';
  String get statusDriverAssigned => isMr ? 'चालक नियुक्त झाला' : 'Driver Assigned';
  String get statusDriverArriving => isMr ? 'चालक येत आहे' : 'Driver Coming to Pickup';
  String get statusDriverArrived => isMr ? 'चालक पोहोचला' : 'Driver Arrived';
  String get statusRideStarted => isMr ? 'प्रवास सुरू आहे' : 'Ride in Progress';
  String get statusRideCompleted => isMr ? 'प्रवास पूर्ण झाला' : 'Ride Completed';
  String get statusCancelled => isMr ? 'प्रवास रद्द झाला' : 'Ride Cancelled';

  // Booking Review & Calculations
  String get bookingConfirmation => isMr ? 'राइड आढावा आणि खात्री' : 'Review & Confirm Ride';
  String get confirmAndBook => isMr ? 'बुकिंग निश्चित करा' : 'Confirm Booking';
  String get pleaseSelectBoth => isMr ? 'कृपया पिकअप आणि ड्रॉप दोन्ही ठिकाणे निवडा.' : 'Please select both pickup and destination locations.';
  String get selectSamePlaceError => isMr ? 'पिकअप आणि ड्रॉप ठिकाण एकच असू शकत नाही.' : 'Pickup and destination cannot be the same.';
  String get bookingInProgress => isMr ? 'बुकिंग प्रक्रिया सुरू आहे...' : 'Processing booking...';
  String get estimatedDistance => isMr ? 'अंदाजित अंतर' : 'Estimated Distance';
  String get estimatedTime => isMr ? 'अंदाजित वेळ' : 'Estimated Time';
  String get baseFareLabel => isMr ? 'बेस भाडे (पहिले १.५ किमी)' : 'Base Fare (First 1.5 km)';
  String get distanceFareLabel => isMr ? 'अंतर भाडे' : 'Distance Fare';
  String get platformFee => isMr ? 'प्लॅटफॉर्म फी' : 'Platform Fee';
  String get zeroPlatformFee => isMr ? '₹० (०% कमिशन)' : '₹0 (0% Commission)';

  // Status & Searching
  String get searchingNearby => isMr ? 'जवळपासच्या रिक्षांचा शोध घेत आहोत...' : 'Searching for nearby auto-rickshaws...';
  String get connectingDriver => isMr ? 'थेट संपर्क साधत आहोत (शून्य कमिशन)' : 'Direct connection (0% commission)';
  String get noDriversTitle => isMr ? 'जवळपास चालक उपलब्ध नाहीत' : 'No Drivers Available Nearby';
  String get noDriversSubtitle => isMr
      ? 'सध्या तुमच्या पिकअप परिसरात कोणतीही रिक्षा उपलब्ध नाही. कृपया काही क्षणांनी पुन्हा शोधा.'
      : 'No auto-rickshaws are currently available near your pickup location. Please retry in a moment.';
  String get searchTimeoutTitle => isMr ? 'शोध वेळ संपली' : 'Driver Search Timed Out';
  String get searchTimeoutSubtitle => isMr
      ? 'कोणत्याही चालकाने अद्याप ही विनंती स्वीकारलेली नाही. तुम्ही पुन्हा शोध घेऊ शकता किंवा विनंती रद्द करू शकता.'
      : 'No driver accepted the request in time. You can retry searching with the same ride request or cancel.';
  String get searchFailureTitle => isMr ? 'चालक शोध अयशस्वी' : 'Unable to Search for Drivers';
  String get searchFailureMessage => isMr
      ? 'चालकांशी संपर्क साधताना नेटवर्क किंवा सर्व्हर त्रुटी आली. कृपया पुन्हा प्रयत्न करा.'
      : 'Could not reach nearby drivers due to a network or service error. Please retry.';
  String get searchOfflineTitle => isMr ? 'इंटरनेट कनेक्शन उपलब्ध नाही' : 'No Internet Connection';
  String get searchOfflineMessage => isMr
      ? 'कृपया इंटरनेट तपासा आणि तुमचा प्रवास शोध पुन्हा सुरू करा.'
      : 'Check your mobile data or Wi-Fi connection and retry finding nearby drivers.';
  String get retrySearch => isMr ? 'पुन्हा शोधा' : 'Retry Search';
  String get driverAcceptedHeading => isMr ? 'चालकाने राइड स्वीकारली!' : 'Driver Accepted Your Ride!';
  String get driverAcceptedSubtitle => isMr
      ? 'तुमचा प्रवास निश्चित झाला आहे. थेट ट्रॅकिंगसाठी पुढे जा.'
      : 'Your driver is confirmed and preparing to head to your pickup spot.';
  String get viewLiveRide => isMr ? 'थेट प्रवास पहा' : 'View Live Ride';
  String get cancelRequest => isMr ? 'विनंती रद्द करा' : 'Cancel Request';
  String get rateYourExperience => isMr ? 'तुमच्या प्रवासाचा अनुभव कसा होता?' : 'How was your ride experience?';
  String get writeFeedback => isMr ? 'प्रतिक्रिया लिहा (ऐच्छिक)' : 'Write feedback (optional)';

  // Payment
  String get paymentMethod => isMr ? 'पेमेंट पद्धत' : 'Payment Method';
  String get cash => isMr ? 'रोख (Cash)' : 'Cash';
  String get onlineUpi => isMr ? 'ऑनलाइन UPI' : 'Online UPI';
  String get scanQrToPay => isMr ? 'QR कोड स्कॅन करा किंवा UPI ID द्वारे पैसे द्या' : 'Scan QR code or pay via driver UPI ID';

  // Driver Strings
  String get statusOnline => isMr ? 'ऑनलाइन' : 'ONLINE';
  String get statusOffline => isMr ? 'ऑफलाइन' : 'OFFLINE';
  String get driverOnlineDesc => isMr ? 'तुम्ही ऑनलाइन आहात आणि राइड विनंत्या स्वीकारू शकता.' : 'You are online and ready to accept ride requests.';
  String get driverOfflineDesc => isMr ? 'तुम्ही ऑफलाइन आहात. विनंत्या मिळवण्यासाठी स्विच चालू करा.' : 'You are offline. Turn on toggle to receive rides.';
  String get newRideRequest => isMr ? 'नवीन राइड विनंती उपलब्ध!' : 'New Ride Request Available!';
  String get todaysRides => isMr ? 'आजच्या राइड्स' : "Today's Rides";
  String get completedRides => isMr ? 'पूर्ण झालेल्या राइड्स' : 'Completed Rides';
  String get todaysEarnings => isMr ? 'आजची एकूण कमाई' : "Today's Earnings";
  String get verificationPending => isMr ? 'खाते पडताळणी प्रलंबित' : 'Account Verification Pending';
  String get verificationPendingDesc => isMr ? 'तुमचे ड्रायव्हर खाते DharRide ॲडमिन टीमद्वारे तपासले जात आहे. मंजूर झाल्यावर तुम्ही राइड्स स्वीकारू शकाल.' : 'Your driver account is being reviewed by the DharRide team. You can accept rides once approved.';

  // Admin
  String get adminDashboard => isMr ? 'ॲडमिन डॅशबोर्ड' : 'Admin Dashboard';
  String get totalUsers => isMr ? 'एकूण वापरकर्ते' : 'Total Users';
  String get totalDrivers => isMr ? 'एकूण चालक' : 'Total Drivers';
  String get pendingDrivers => isMr ? 'प्रलंबित चालक' : 'Pending Drivers';
  String get approvedDrivers => isMr ? 'मंजूर चालक' : 'Approved Drivers';
  String get activeRides => isMr ? 'सक्रिय राइड्स' : 'Active Rides';
  String get userManagement => isMr ? 'वापरकर्ता व्यवस्थापन' : 'User Management';
  String get driverManagement => isMr ? 'चालक व्यवस्थापन' : 'Driver Management';
  String get rideManagement => isMr ? 'राइड्स व्यवस्थापन' : 'Ride Audit & Management';
  String get complaintsManagement => isMr ? 'तक्रारी व मदत' : 'Complaints & Support';
  String get announcements => isMr ? 'सूचना व घोषणा' : 'Announcements';

  // Navigation Tabs
  String get tabHome => isMr ? 'होम' : 'Home';
  String get tabRides => isMr ? 'माझ्या राइड्स' : 'My Rides';
  String get tabNotifications => isMr ? 'सूचना' : 'Notifications';
  String get tabProfile => isMr ? 'प्रोफाईल' : 'Profile';
  String get tabDashboard => isMr ? 'डॅशबोर्ड' : 'Dashboard';

  // Language settings
  String get languageSettings => isMr ? 'भाषा / Language' : 'Language / भाषा';
  String get english => 'English (इंग्रजी)';
  String get marathi => 'मराठी';

  // Notifications & Settings
  String get notificationSettings => isMr ? 'सूचना सेटिंग्ज' : 'Notification Settings';
  String get filterAll => isMr ? 'सर्व' : 'All';
  String get filterRides => isMr ? 'राइड्स' : 'Rides';
  String get filterAlerts => isMr ? 'सूचना व इशारे' : 'Alerts';
  String get markAllAsRead => isMr ? 'सर्व वाचलेले' : 'Mark all as read';
  String get clearAllNotifications => isMr ? 'सर्व साफ करा' : 'Clear all';
  String get clearNotificationsTitle => isMr ? 'सर्व सूचना साफ करायच्या का?' : 'Clear all notifications?';
  String get clearNotificationsDesc => isMr
      ? 'हे तुमच्या इतिहासामधून सर्व सूचना काढून टाकेल.'
      : 'This will remove all notification items from your history.';
  String get noNotificationsYet => isMr ? 'कोणतीही सूचना नाही' : 'No notifications yet';
  String get noNotificationsCategory => isMr
      ? 'या वर्गात सध्या कोणतीही सूचना नाही.'
      : 'No notifications in this category yet.';
  String get markedAllAsReadMessage => isMr
      ? 'सर्व सूचना वाचल्या म्हणून चिन्हांकित केल्या'
      : 'All notifications marked as read';
  String get notificationsClearedMessage => isMr
      ? 'सर्व सूचना साफ केल्या'
      : 'All notifications cleared';
  String get rideUpdates => isMr ? 'राइड अपडेट्स' : 'Ride Updates';
  String get rideUpdatesDesc => isMr
      ? 'चालक नियुक्त, येत आहे, प्रवास सुरू आणि पूर्ण झाल्याच्या सूचना'
      : 'Live alerts for driver assignment, arrival, trip start, and completion';
  String get bookingAlerts => isMr ? 'बुकिंग अलर्ट्स' : 'Booking Alerts';
  String get bookingAlertsDesc => isMr
      ? 'नवीन राइड विनंत्या आणि त्वरित बुकिंग पुष्टीकरण'
      : 'Instant alerts for new ride requests and booking confirmations';
  String get notificationSounds => isMr ? 'सूचना आवाज' : 'Notification Sounds';
  String get notificationSoundsDesc => isMr
      ? 'सूचना आल्यावर ऑडिओ टोन वाजवा'
      : 'Play an audible tone when new ride alerts arrive';
  String get vibrationAlerts => isMr ? 'कंपन (Vibration)' : 'Vibration Alerts';
  String get vibrationAlertsDesc => isMr
      ? 'महत्त्वाच्या राइड टप्प्यांवर व्हायब्रेट करा'
      : 'Vibrate for critical ride updates and arrivals';
  String get promotionalAndSystem => isMr ? 'सिस्टम व व्यासपीठ घोषणा' : 'System & Service Announcements';
  String get promotionalAndSystemDesc => isMr
      ? 'धाराशिव सेवा अपडेट्स आणि ०% कमिशन धोरण सूचना'
      : 'Dharashiv local platform updates and 0% commission announcements';
  String get resetMockNotifications => isMr ? 'डेमो सूचना रीसेट करा' : 'Reset Demo Notifications';
  String get simulateNotification => isMr ? 'चाचणी सूचना पाठवा' : 'Simulate Test Alert';
  String get testNotificationSent => isMr ? 'चाचणी सूचना पाठवली!' : 'Test notification generated!';
  String get testNotification => isMr ? 'चाचणी सूचना' : 'Test Notification';
  String get testNotificationPreview => isMr ? 'स्थानिक सूचना पूर्वावलोकन' : 'Local Notification Preview';
  String get testNotificationTriggered => isMr ? 'Android स्थानिक सूचना पाठवली!' : 'Android local notification triggered!';
  String get notificationPermissionDenied => isMr
      ? 'सूचना परवानगी नाकारली गेली आहे. कृपया डिव्हाइस सेटिंग्जमध्ये चालू करा.'
      : 'Notification permission denied. Please allow notifications in device settings.';
  String get testAllNotifications => isMr ? 'सर्व सूचना चाचणी' : 'Test All Types';
  String get typeRideRequested => isMr ? 'राइड विनंती' : 'Ride Requested';
  String get typeRideAccepted => isMr ? 'राइड स्वीकारली' : 'Ride Accepted';
  String get typeDriverArriving => isMr ? 'चालक येत आहे' : 'Driver Arriving';
  String get typeDriverArrived => isMr ? 'चालक पोहोचला' : 'Driver Arrived';
  String get typeRideStarted => isMr ? 'प्रवास सुरू' : 'Ride Started';
  String get typeRideCompleted => isMr ? 'प्रवास पूर्ण' : 'Ride Completed';
  String get typeRideCancelled => isMr ? 'प्रवास रद्द' : 'Ride Cancelled';

  // Actionable Notification Buttons
  String get actionAcceptRide => isMr ? 'स्वीकारा' : 'Accept Ride';
  String get actionRejectRide => isMr ? 'नाकारा' : 'Reject Ride';
  String get actionAccept => isMr ? 'स्वीकारा' : 'Accept';
  String get actionDecline => isMr ? 'नाकारा' : 'Decline';
  String get actionViewRide => isMr ? 'राइड पहा' : 'View Ride';
  String get actionViewLive => isMr ? 'थेट पहा' : 'View Live';
  String get actionViewDetails => isMr ? 'तपशील पहा' : 'View Details';
  String get actionOk => isMr ? 'ठीक आहे' : 'OK';
  String get actionTrackRide => isMr ? 'प्रवास ट्रॅक करा' : 'Track Ride';
  String get actionCallCustomer => isMr ? 'ग्राहकाला कॉल करा' : 'Call Customer';
  String get actionCallDriver => isMr ? 'चालकाला कॉल करा' : 'Call Driver';
  String get actionRateRide => isMr ? 'रेटिंग द्या' : 'Rate Ride';
  String get actionViewReceipt => isMr ? 'पावती पहा' : 'View Receipt';
  String get actionBookAgain => isMr ? 'पुन्हा बुक करा' : 'Book Again';
  String get actionViewEarnings => isMr ? 'कमाई पहा' : 'View Earnings';
  String get actionDriverHome => isMr ? 'चालक डॅशबोर्ड' : 'Driver Dashboard';
  String get actionFindRides => isMr ? 'नवीन राइड शोधा' : 'Find Rides';
  String get actionViewAlerts => isMr ? 'सूचना पहा' : 'View Alerts';
  String get actionManageAlerts => isMr ? 'घोषणा व्यवस्थापित करा' : 'Manage Alerts';
  String get actionRideAcceptedSuccess => isMr ? 'राइड स्वीकारली! पिकअप मार्ग उघडत आहे...' : 'Ride accepted! Opening pickup route...';
  String get actionRideDeclinedSuccess => isMr ? 'राइड नाकारली' : 'Ride declined';
  String get actionRideCancelledSuccess => isMr ? 'राइड रद्द केली' : 'Ride cancelled';
  String get actionCalling => isMr ? 'कॉल सुरू करत आहोत...' : 'Calling...';

  // Customer Edit Profile
  String get editProfile => isMr ? 'प्रोफाईल संपादित करा' : 'Edit Profile';
  String get editProfileSubtitle => isMr
      ? 'तुमचे नाव अद्यतनित करा. नोंदणीकृत मोबाईल नंबर बदलता येत नाही.'
      : 'Update your display name. Your registered mobile number cannot be changed.';
  String get displayNameLabel => isMr ? 'ग्राहक नाव' : 'Display Name';
  String get displayNameHint =>
      isMr ? 'तुमचे पूर्ण नाव प्रविष्ट करा' : 'Enter your full name';
  String get registeredMobileLabel =>
      isMr ? 'नोंदणीकृत मोबाईल नंबर' : 'Registered Mobile Number';
  String get mobileReadOnlyBadge => isMr ? 'फक्त वाचनीय' : 'Read-only';
  String get mobileReadOnlyNote => isMr
      ? 'सुरक्षिततेसाठी नोंदणीकृत मोबाईल नंबर निश्चित आहे आणि येथे बदलता येत नाही.'
      : 'Your registered mobile number is fixed and cannot be modified here.';
  String get saveChanges => isMr ? 'बदल जतन करा' : 'Save Changes';
  String get savingChanges => isMr ? 'जतन करत आहे...' : 'Saving...';
  String get profileUpdateSuccess => isMr
      ? 'प्रोफाईल यशस्वीरित्या अद्यतनित केले'
      : 'Profile updated successfully';
  String get profileUpdateError => isMr
      ? 'प्रोफाईल अद्यतनित करता आले नाही. कृपया पुन्हा प्रयत्न करा.'
      : 'Unable to update profile. Please try again.';
  String get profileValidationErrorBanner => isMr
      ? 'कृपया जतन करण्यापूर्वी नावाची त्रुटी दुरुस्त करा.'
      : 'Please fix the name validation error before saving.';
  String get nameRequiredError =>
      isMr ? 'कृपया तुमचे नाव प्रविष्ट करा' : 'Name is required';
  String get nameTooShortError => isMr
      ? 'नाव किमान २ अक्षरांचे असावे'
      : 'Name must be at least 2 characters';
  String get nameTooLongError => isMr
      ? 'नाव ५० अक्षरांपेक्षा जास्त नसावे'
      : 'Name cannot exceed 50 characters';
  String get nameInvalidError => isMr
      ? 'कृपया नावामध्ये फक्त वैध अक्षरे आणि स्पेस वापरा'
      : 'Please enter a valid name using letters only';

  // Driver Edit Profile & KYC Access Restriction
  String get driverEditProfileSubtitle => isMr
      ? 'फक्त तुमचे चालक नाव संपादित करा. मोबाईल नंबर व वाहनाचा तपशील निश्चित आहे.'
      : 'Only your display name can be edited. Mobile number and vehicle details are read-only.';
  String get driverDisplayNameLabel =>
      isMr ? 'चालक नाव' : 'Driver Display Name';
  String get vehicleDetailsReadOnlyTitle =>
      isMr ? 'ऑटो रिक्षा तपशील' : 'Auto-Rickshaw Details';
  String get kycStatusOnlyTitle =>
      isMr ? 'KYC पडताळणी स्थिती' : 'KYC Verification Status';
  String get kycDocsRestrictedNote => isMr
      ? 'सुरक्षिततेसाठी KYC कागदपत्रे फक्त Admin तपासणीसाठी राखीव आहेत. चालक पॅनेलमध्ये कागदपत्रे, फाइल नावे किंवा प्रीव्ह्यू उपलब्ध नाहीत.'
      : 'For security, KYC documents are restricted to Admin review only and cannot be viewed, downloaded, or accessed in the Driver Panel.';
  String get vehicleOrKycCorrectionNote => isMr
      ? 'मोबाईल नंबर, वाहन तपशील किंवा KYC दुरुस्तीसाठी मदत व साहाय्य (Help & Support) द्वारे Admin कडे विनंती पाठवा.'
      : 'Vehicle or KYC correction requests must go through Help & Support for Admin review.';
  String get requestCorrectionViaSupport => isMr
      ? 'मदत व साहाय्य द्वारे दुरुस्ती विनंती करा'
      : 'Request Correction via Help & Support';

  String kycStatusLabel(DriverVerificationStatus status) {
    switch (status) {
      case DriverVerificationStatus.approved:
        return isMr ? 'मंजूर (Approved)' : 'Approved';
      case DriverVerificationStatus.pending:
        return isMr ? 'प्रलंबित (Pending)' : 'Pending';
      case DriverVerificationStatus.rejected:
        return isMr ? 'नाकारलेले (Rejected)' : 'Rejected';
      case DriverVerificationStatus.suspended:
        return isMr ? 'निलंबित (Suspended)' : 'Suspended';
    }
  }
}
