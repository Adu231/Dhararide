import {
  AdminNotification,
  ComplaintModel,
  ComplaintStatus,
  DriverModel,
  DriverVerificationStatus,
  ReviewModerationStatus,
  RideModel,
  UserModel,
} from '../types/dharride';
import { applyReviewModeration } from '../utils/rideRatings';

function createSecureDocSvgPreview(title: string, subtitle: string, accent = '#FFC107'): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="360" viewBox="0 0 600 360">
    <rect width="600" height="360" rx="16" fill="#F8F9FA" stroke="#E5E7EB" stroke-width="2"/>
    <rect width="600" height="56" rx="16" fill="#111111"/>
    <rect y="40" width="600" height="16" fill="#111111"/>
    <circle cx="32" cy="28" r="10" fill="${accent}"/>
    <text x="54" y="33" font-family="sans-serif" font-size="16" font-weight="bold" fill="#FFFFFF">DharRide Secure Document Vault</text>
    <text x="300" y="150" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="bold" fill="#111111">${title}</text>
    <text x="300" y="185" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#6B7280">${subtitle}</text>
    <rect x="175" y="220" width="250" height="40" rx="8" fill="#FFF8E1" stroke="#FFC107"/>
    <text x="300" y="245" text-anchor="middle" font-family="sans-serif" font-size="12" font-weight="bold" fill="#111111">Authenticated Admin Preview Only</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

// Mirrors DemoData in lib/data/demo/demo_data.dart
class MockAdapterStore {
  users: UserModel[] = [
    {
      id: 'usr_cust_01',
      name: 'Aditya Patil',
      phone: '9822012345',
      role: 'customer',
      language: 'en',
      isSuspended: false,
      createdAt: '2026-09-25',
    },
    {
      id: 'usr_cust_02',
      name: 'Pooja Kulkarni',
      phone: '9822987654',
      role: 'customer',
      language: 'mr',
      isSuspended: false,
      createdAt: '2026-10-02',
    },
    {
      id: 'usr_cust_03',
      name: 'Omkar Deshmukh',
      phone: '9890112233',
      role: 'customer',
      language: 'mr',
      isSuspended: false,
      createdAt: '2026-11-12',
    },
    {
      id: 'usr_driv_01',
      name: 'Ramesh Shinde',
      phone: '9422054321',
      role: 'driver',
      language: 'mr',
      isSuspended: false,
      createdAt: '2026-09-18',
    },
    {
      id: 'usr_driv_03',
      name: 'Santosh Gaikwad',
      phone: '9822345678',
      role: 'driver',
      language: 'mr',
      isSuspended: false,
      createdAt: '2026-09-22',
    },
    {
      id: 'usr_driv_04',
      name: 'Sachin More',
      phone: '9765432109',
      role: 'driver',
      language: 'mr',
      isSuspended: false,
      createdAt: '2026-10-05',
    },
    {
      id: 'usr_driv_02',
      name: 'Vikas Jadhav',
      phone: '9850123456',
      role: 'driver',
      language: 'mr',
      isSuspended: false,
      createdAt: '2026-11-26',
    },
    {
      id: 'usr_adm_01',
      name: 'System Admin',
      phone: '9999900000',
      email: 'admin@dharride.in',
      role: 'admin',
      language: 'en',
      isSuspended: false,
      createdAt: '2026-09-01',
    },
  ];

  drivers: DriverModel[] = [
    {
      id: 'drv_01',
      userId: 'usr_driv_01',
      name: 'Ramesh Shinde',
      phone: '9422054321',
      autoNumber: 'MH-25-AZ-4589',
      upiId: 'ramesh.shinde@ybl',
      verificationStatus: 'approved',
      isSuspended: false,
      availability: 'online',
      rating: 4.9,
      totalRides: 142,
      totalEarnings: 3840,
      currentLatitude: 18.187,
      currentLongitude: 76.0415,
      createdAt: '2026-09-18',
      documents: {
        documentConsentGiven: true,
        consentTimestamp: '2026-09-18T10:15:00Z',
        aadhaarFront: {
          type: 'aadhaarFront',
          fileName: 'ramesh_aadhaar_front.jpg',
          fileSizeBytes: 842100,
          uploadedAt: '2026-09-18',
          isMasked: true,
          secureStorageKey: 'private/drivers/drv_01/aadhaar_front.jpg',
          signedPreviewUrl: createSecureDocSvgPreview('Aadhaar Card – Front Side', 'Ramesh Shinde • Masked Aadhaar'),
        },
        aadhaarBack: {
          type: 'aadhaarBack',
          fileName: 'ramesh_aadhaar_back.jpg',
          fileSizeBytes: 765400,
          uploadedAt: '2026-09-18',
          isMasked: true,
          secureStorageKey: 'private/drivers/drv_01/aadhaar_back.jpg',
          signedPreviewUrl: createSecureDocSvgPreview('Aadhaar Card – Back Side', 'Dharashiv Address Verified'),
        },
        drivingLicenceFront: {
          type: 'drivingLicenceFront',
          fileName: 'ramesh_dl_front.jpg',
          fileSizeBytes: 912000,
          uploadedAt: '2026-09-18',
          isMasked: false,
          secureStorageKey: 'private/drivers/drv_01/dl_front.jpg',
          signedPreviewUrl: createSecureDocSvgPreview('Driving Licence – Front', 'Commercial Auto Rickshaw DL'),
        },
        drivingLicenceBack: {
          type: 'drivingLicenceBack',
          fileName: 'ramesh_dl_back.jpg',
          fileSizeBytes: 688000,
          uploadedAt: '2026-09-18',
          isMasked: false,
          secureStorageKey: 'private/drivers/drv_01/dl_back.jpg',
          signedPreviewUrl: createSecureDocSvgPreview('Driving Licence – Back', 'Valid through 2031'),
        },
        rcBook: {
          type: 'rcBook',
          fileName: 'mh25az4589_rc.jpg',
          fileSizeBytes: 1024000,
          uploadedAt: '2026-09-18',
          isMasked: false,
          secureStorageKey: 'private/drivers/drv_01/rc_book.jpg',
          signedPreviewUrl: createSecureDocSvgPreview('Vehicle RC Book', 'Reg No: MH-25-AZ-4589'),
        },
        driverPhoto: {
          type: 'driverProfilePhoto',
          fileName: 'ramesh_profile.jpg',
          fileSizeBytes: 512000,
          uploadedAt: '2026-09-18',
          isMasked: false,
          secureStorageKey: 'private/drivers/drv_01/profile.jpg',
          signedPreviewUrl: createSecureDocSvgPreview('Driver Profile Photo', 'Ramesh Shinde'),
        },
      },
    },
    {
      id: 'drv_03',
      userId: 'usr_driv_03',
      name: 'Santosh Gaikwad',
      phone: '9822345678',
      autoNumber: 'MH-25-BK-1102',
      upiId: 'santosh.auto@upi',
      verificationStatus: 'approved',
      isSuspended: false,
      availability: 'online',
      rating: 4.8,
      totalRides: 98,
      totalEarnings: 2450,
      createdAt: '2026-09-22',
    },
    {
      id: 'drv_04',
      userId: 'usr_driv_04',
      name: 'Sachin More',
      phone: '9765432109',
      autoNumber: 'MH-25-CY-7788',
      upiId: 'sachin.more@oksbi',
      verificationStatus: 'approved',
      isSuspended: false,
      availability: 'offline',
      rating: 4.7,
      totalRides: 64,
      totalEarnings: 1820,
      createdAt: '2026-10-05',
    },
    {
      id: 'drv_02',
      userId: 'usr_driv_02',
      name: 'Vikas Jadhav',
      phone: '9850123456',
      autoNumber: 'MH-25-BX-8812',
      upiId: 'vikas.jadhav@okaxis',
      verificationStatus: 'pending',
      isSuspended: false,
      availability: 'offline',
      rating: 4.5,
      totalRides: 0,
      totalEarnings: 0,
      createdAt: '2026-11-26',
      documents: {
        documentConsentGiven: true,
        consentTimestamp: '2026-11-26T14:20:00Z',
        aadhaarFront: {
          type: 'aadhaarFront',
          fileName: 'vikas_aadhaar_front.jpg',
          fileSizeBytes: 910240,
          uploadedAt: '2026-11-26',
          isMasked: true,
          secureStorageKey: 'private/drivers/drv_02/aadhaar_front.jpg',
          signedPreviewUrl: createSecureDocSvgPreview('Aadhaar Card – Front Side', 'Vikas Jadhav • Pending Verification'),
        },
        aadhaarBack: {
          type: 'aadhaarBack',
          fileName: 'vikas_aadhaar_back.jpg',
          fileSizeBytes: 812000,
          uploadedAt: '2026-11-26',
          isMasked: true,
          secureStorageKey: 'private/drivers/drv_02/aadhaar_back.jpg',
          signedPreviewUrl: createSecureDocSvgPreview('Aadhaar Card – Back Side', 'Dharashiv Address'),
        },
        drivingLicenceFront: {
          type: 'drivingLicenceFront',
          fileName: 'vikas_dl_front.jpg',
          fileSizeBytes: 950000,
          uploadedAt: '2026-11-26',
          isMasked: false,
          secureStorageKey: 'private/drivers/drv_02/dl_front.jpg',
          signedPreviewUrl: createSecureDocSvgPreview('Driving Licence – Front', 'Auto Transport Class'),
        },
        drivingLicenceBack: {
          type: 'drivingLicenceBack',
          fileName: 'vikas_dl_back.jpg',
          fileSizeBytes: 720000,
          uploadedAt: '2026-11-26',
          isMasked: false,
          secureStorageKey: 'private/drivers/drv_02/dl_back.jpg',
          signedPreviewUrl: createSecureDocSvgPreview('Driving Licence – Back', 'Expiry: 2033'),
        },
        rcBook: {
          type: 'rcBook',
          fileName: 'mh25bx8812_rc.jpg',
          fileSizeBytes: 1120000,
          uploadedAt: '2026-11-26',
          isMasked: false,
          secureStorageKey: 'private/drivers/drv_02/rc_book.jpg',
          signedPreviewUrl: createSecureDocSvgPreview('Vehicle RC Book', 'Reg No: MH-25-BX-8812'),
        },
        driverPhoto: {
          type: 'driverProfilePhoto',
          fileName: 'vikas_profile.jpg',
          fileSizeBytes: 495000,
          uploadedAt: '2026-11-26',
          isMasked: false,
          secureStorageKey: 'private/drivers/drv_02/profile.jpg',
          signedPreviewUrl: createSecureDocSvgPreview('Driver Profile Photo', 'Vikas Jadhav'),
        },
      },
    },
  ];

  rides: RideModel[] = [
    {
      id: 'RIDE-9025',
      customerId: 'usr_cust_01',
      customerName: 'Aditya Patil',
      customerPhone: '9822012345',
      driverId: 'drv_01',
      driverName: 'Ramesh Shinde',
      driverPhone: '9422054321',
      autoNumber: 'MH-25-AZ-4589',
      driverRating: 4.9,
      pickup: {
        placeName: 'Dharashiv Central Bus Stand',
        address: 'State Highway 67, Bus Stand Area, Dharashiv',
        latitude: 18.1865,
        longitude: 76.041,
      },
      destination: {
        placeName: 'Government Civil Hospital & College',
        address: 'Hospital Road, Civil Lines, Dharashiv',
        latitude: 18.181,
        longitude: 76.038,
      },
      suggestedFare: 30,
      finalFare: 30,
      status: 'rideStarted',
      paymentMethod: 'cash',
      paymentStatus: 'pending',
      passengerCount: 2,
      createdAt: '2026-11-29 15:40',
      acceptedAt: '2026-11-29 15:42',
    },
    {
      id: 'RIDE-9021',
      customerId: 'usr_cust_01',
      customerName: 'Aditya Patil',
      customerPhone: '9822012345',
      driverId: 'drv_01',
      driverName: 'Ramesh Shinde',
      driverPhone: '9422054321',
      autoNumber: 'MH-25-AZ-4589',
      driverRating: 4.9,
      pickup: {
        placeName: 'Dharashiv Central Bus Stand',
        address: 'State Highway 67, Bus Stand Area, Dharashiv',
        latitude: 18.1865,
        longitude: 76.041,
      },
      destination: {
        placeName: 'Main Kapad Market & Shivaji Chowk',
        address: 'Main Market Road, Dharashiv City',
        latitude: 18.188,
        longitude: 76.045,
      },
      suggestedFare: 20,
      finalFare: 20,
      status: 'rideCompleted',
      paymentMethod: 'cash',
      paymentStatus: 'confirmed',
      passengerCount: 1,
      ratingGiven: 5,
      ratingComment: 'Clean auto and punctual pickup.',
      createdAt: '2026-11-28 10:15',
      acceptedAt: '2026-11-28 10:17',
      completedAt: '2026-11-28 10:28',
    },
    {
      id: 'RIDE-9018',
      customerId: 'usr_cust_02',
      customerName: 'Pooja Kulkarni',
      customerPhone: '9822987654',
      driverId: 'drv_03',
      driverName: 'Santosh Gaikwad',
      driverPhone: '9822345678',
      autoNumber: 'MH-25-BK-1102',
      driverRating: 4.8,
      pickup: {
        placeName: 'Dharashiv Railway Station',
        address: 'Station Road, Railway Colony, Dharashiv',
        latitude: 18.192,
        longitude: 76.052,
      },
      destination: {
        placeName: 'Government Civil Hospital & College',
        address: 'Hospital Road, Civil Lines, Dharashiv',
        latitude: 18.181,
        longitude: 76.038,
      },
      suggestedFare: 45,
      finalFare: 45,
      status: 'rideCompleted',
      paymentMethod: 'onlineUpi',
      paymentStatus: 'confirmed',
      transactionId: 'UPI-TXN-44981203',
      passengerCount: 3,
      ratingGiven: 5,
      createdAt: '2026-11-27 16:40',
      acceptedAt: '2026-11-27 16:42',
      completedAt: '2026-11-27 17:02',
    },
    {
      id: 'RIDE-9014',
      customerId: 'usr_cust_03',
      customerName: 'Omkar Deshmukh',
      customerPhone: '9890112233',
      driverId: 'drv_04',
      driverName: 'Sachin More',
      driverPhone: '9765432109',
      autoNumber: 'MH-25-CY-7788',
      pickup: {
        placeName: 'Shri Tulja Bhavani Temple Road',
        address: 'Tuljapur Naka, Dharashiv Bypass',
        latitude: 18.195,
        longitude: 76.049,
      },
      destination: {
        placeName: 'Dharashiv Central Bus Stand',
        address: 'State Highway 67, Bus Stand Area, Dharashiv',
        latitude: 18.1865,
        longitude: 76.041,
      },
      suggestedFare: 40,
      status: 'cancelled',
      paymentMethod: 'cash',
      paymentStatus: 'pending',
      passengerCount: 2,
      cancelReason: 'Travel plan changed.',
      cancelledByUserId: 'usr_cust_03',
      cancelledByRole: 'customer',
      cancelledByName: 'Omkar Deshmukh',
      cancelledByPhone: '9890112233',
      cancellationReasonCode: 'travel_plan_changed',
      cancellationReason: 'Travel plan changed.',
      cancelledAt: '2026-11-26 09:09',
      previousStatusBeforeCancel: 'driverAccepted',
      createdAt: '2026-11-26 09:05',
    },
    {
      id: 'RIDE-9012',
      customerId: 'usr_cust_01',
      customerName: 'Aditya Patil',
      customerPhone: '9822012345',
      driverId: 'drv_01',
      driverName: 'Ramesh Shinde',
      driverPhone: '9823011223',
      autoNumber: 'MH-25-AZ-4589',
      pickup: {
        placeName: 'Dharashiv Railway Station',
        address: 'Station Road, Railway Colony, Dharashiv',
        latitude: 18.181,
        longitude: 76.032,
      },
      destination: {
        placeName: 'Government Civil Hospital & College',
        address: 'Hospital Road, Civil Lines, Dharashiv',
        latitude: 18.188,
        longitude: 76.046,
      },
      suggestedFare: 30,
      finalFare: 30,
      status: 'cancelled',
      paymentMethod: 'cash',
      paymentStatus: 'pending',
      passengerCount: 1,
      cancelReason: 'Vehicle has a technical problem.',
      cancelledByUserId: 'drv_01',
      cancelledByRole: 'driver',
      cancelledByName: 'Ramesh Shinde',
      cancelledByPhone: '9823011223',
      cancellationReasonCode: 'vehicle_technical_problem',
      cancellationReason: 'Vehicle has a technical problem.',
      cancelledAt: '2026-11-25 14:22',
      previousStatusBeforeCancel: 'driverArriving',
      createdAt: '2026-11-25 14:15',
    },
    {
      id: 'RIDE-9009',
      customerId: 'usr_cust_02',
      customerName: 'Pooja Kulkarni',
      customerPhone: '9822556677',
      driverId: 'drv_02',
      driverName: 'Suresh Jadhav',
      driverPhone: '9823099887',
      autoNumber: 'MH-25-B-1122',
      pickup: {
        placeName: 'Shivaji Chowk',
        address: 'Main Market Road, Dharashiv',
        latitude: 18.185,
        longitude: 76.040,
      },
      destination: {
        placeName: 'MIDC Industrial Area',
        address: 'Barshi Road, MIDC Dharashiv',
        latitude: 18.202,
        longitude: 76.058,
      },
      suggestedFare: 55,
      status: 'cancelled',
      paymentMethod: 'onlineUpi',
      paymentStatus: 'pending',
      passengerCount: 2,
      cancelReason: 'Other reason. (Pickup gate was closed due to procession)',
      cancelledByUserId: 'usr_cust_02',
      cancelledByRole: 'customer',
      cancelledByName: 'Pooja Kulkarni',
      cancelledByPhone: '9822556677',
      cancellationReasonCode: 'other',
      cancellationReason: 'Other reason.',
      cancellationNote: 'Pickup gate was closed due to procession',
      cancelledAt: '2026-11-24 18:45',
      previousStatusBeforeCancel: 'driverArrived',
      createdAt: '2026-11-24 18:35',
    },
    {
      id: 'RIDE-9005',
      customerId: 'usr_cust_03',
      customerName: 'Omkar Deshmukh',
      customerPhone: '9890112233',
      driverId: 'drv_03',
      driverName: 'Mahesh Kale',
      driverPhone: '9881122334',
      autoNumber: 'MH-25-DX-3344',
      pickup: {
        placeName: 'Dharashiv Central Bus Stand',
        address: 'State Highway 67, Bus Stand Area, Dharashiv',
        latitude: 18.1865,
        longitude: 76.041,
      },
      destination: {
        placeName: 'Collector Office',
        address: 'Administrative Campus, Dharashiv',
        latitude: 18.191,
        longitude: 76.044,
      },
      suggestedFare: 25,
      status: 'cancelled',
      paymentMethod: 'cash',
      paymentStatus: 'pending',
      passengerCount: 1,
      cancelReason: 'Customer is not answering calls.',
      cancelledByUserId: 'drv_03',
      cancelledByRole: 'driver',
      cancelledByName: 'Mahesh Kale',
      cancelledByPhone: '9881122334',
      cancellationReasonCode: 'customer_not_answering',
      cancellationReason: 'Customer is not answering calls.',
      cancelledAt: '2026-11-23 11:18',
      previousStatusBeforeCancel: 'driverArrived',
      createdAt: '2026-11-23 11:05',
    },
  ];

  complaints: ComplaintModel[] = [
    {
      id: 'CMP-101',
      userId: 'usr_cust_02',
      userName: 'Pooja Kulkarni',
      userRole: 'customer',
      rideId: 'RIDE-9018',
      category: 'Fare & Billing',
      description: 'Driver requested ₹10 extra for waiting 5 minutes at railway station.',
      status: 'inReview',
      adminNotes: 'Reviewing wait-time policy with driver.',
      createdAt: '2026-11-27',
    },
    {
      id: 'CMP-102',
      userId: 'usr_driv_01',
      userName: 'Ramesh Shinde',
      userRole: 'driver',
      category: 'Map Pin Issue',
      description: 'Bus stand pickup pin slightly offset near outer gate.',
      status: 'open',
      createdAt: '2026-11-28',
    },
  ];

  notifications: AdminNotification[] = [
    {
      id: 'ntf_1',
      type: 'driver_verification',
      title: 'New Driver Verification Pending',
      message: 'Vikas Jadhav (MH-25-BX-8812) uploaded all 6 KYC documents for review.',
      timestamp: '10 mins ago',
      isRead: false,
      targetRoute: '/drivers',
    },
    {
      id: 'ntf_2',
      type: 'complaint',
      title: 'Support Ticket #CMP-102 Opened',
      message: 'Driver Ramesh Shinde reported a pickup pin offset near Dharashiv Bus Stand.',
      timestamp: '2 hours ago',
      isRead: false,
      targetRoute: '/support',
    },
    {
      id: 'ntf_3',
      type: 'registration',
      title: 'New Customer Registered',
      message: 'Omkar Deshmukh (+91 9890112233) completed OTP registration.',
      timestamp: 'Yesterday',
      isRead: true,
      targetRoute: '/customers',
    },
  ];

  approveDriver(driverId: string) {
    this.drivers = this.drivers.map((d) =>
      d.id === driverId
        ? {
            ...d,
            verificationStatus: 'approved' as DriverVerificationStatus,
            isSuspended: false,
            rejectionReason: undefined,
          }
        : d
    );
  }

  rejectDriver(driverId: string, reason: string) {
    this.drivers = this.drivers.map((d) =>
      d.id === driverId
        ? {
            ...d,
            verificationStatus: 'rejected' as DriverVerificationStatus,
            isSuspended: false,
            rejectionReason: reason,
            availability: 'offline',
          }
        : d
    );
  }

  setDriverSuspension(driverId: string, suspend: boolean) {
    this.drivers = this.drivers.map((d) =>
      d.id === driverId
        ? {
            ...d,
            isSuspended: suspend,
            // Preserve prior KYC approval status when separating suspension from KYC
            verificationStatus: (d.verificationStatus === 'suspended'
              ? 'approved'
              : d.verificationStatus) as DriverVerificationStatus,
            availability: suspend ? 'offline' : d.availability,
          }
        : d
    );
  }

  toggleCustomerSuspension(userId: string) {
    this.users = this.users.map((u) =>
      u.id === userId ? { ...u, isSuspended: !u.isSuspended } : u
    );
  }

  updateComplaint(id: string, status: ComplaintStatus, adminNotes?: string) {
    this.complaints = this.complaints.map((c) =>
      c.id === id ? { ...c, status, adminNotes: adminNotes ?? c.adminNotes } : c
    );
  }

  moderateRideReview(
    rideId: string,
    status: ReviewModerationStatus,
    note?: string,
    adminName = 'System Admin'
  ): RideModel {
    let updatedRide: RideModel | undefined;
    this.rides = this.rides.map((r) => {
      if (r.id === rideId) {
        updatedRide = applyReviewModeration(r, status, note, adminName);
        return updatedRide;
      }
      return r;
    });
    if (!updatedRide) {
      throw new Error(`Ride ${rideId} not found.`);
    }
    return updatedRide;
  }

  markNotificationRead(id: string) {
    this.notifications = this.notifications.map((n) =>
      n.id === id ? { ...n, isRead: true } : n
    );
  }

  markAllNotificationsRead() {
    this.notifications = this.notifications.map((n) => ({ ...n, isRead: true }));
  }
}

export const mockStore = new MockAdapterStore();

