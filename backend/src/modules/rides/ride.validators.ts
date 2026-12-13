import { z } from 'zod';

const coordinatePointSchema = z
  .object({
    placeName: z.string().trim().min(1, 'Place name is required').max(200),
    address: z.string().trim().min(1, 'Address is required').max(400),
    latitude: z
      .number()
      .finite()
      .min(-90, 'Latitude must be >= -90')
      .max(90, 'Latitude must be <= 90'),
    longitude: z
      .number()
      .finite()
      .min(-180, 'Longitude must be >= -180')
      .max(180, 'Longitude must be <= 180'),
  })
  .strict();

export const createRideBodySchema = z
  .object({
    pickup: coordinatePointSchema,
    destination: coordinatePointSchema,
    passengerCount: z.number().int().min(1).max(4).default(1),
    paymentMethod: z.enum(['cash', 'onlineUpi']).default('cash'),
    offeredFare: z
      .number()
      .finite()
      .min(20, 'Minimum fare is ₹20')
      .max(5000, 'Offered fare exceeds maximum limit')
      .optional(),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
  })
  .strict()
  .refine(
    (data) =>
      Math.abs(data.pickup.latitude - data.destination.latitude) > 1e-5 ||
      Math.abs(data.pickup.longitude - data.destination.longitude) > 1e-5,
    {
      message: 'Pickup and destination coordinates must be different.',
      path: ['destination'],
    },
  );

export const listRidesQuerySchema = z.object({
  scope: z.enum(['active', 'archived']).default('active'),
  format: z.enum(['envelope', 'array']).optional(),
});

export const acceptRideBodySchema = z
  .object({
    agreedFare: z.number().finite().min(20).max(5000).optional(),
  })
  .optional()
  .default({});

export const verifyArrivalCodeBodySchema = z
  .object({
    code: z
      .string()
      .trim()
      .regex(/^\d{4}$/, 'Arrival verification code must be 4 digits'),
  })
  .strict();

export const cancelRideBodySchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
    reasonCode: z.string().trim().max(64).optional(),
  })
  .optional()
  .default({});

export const updateDriverLocationBodySchema = z
  .object({
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
  })
  .strict();

export const submitRideRatingBodySchema = z
  .object({
    ratingValue: z.number().int().min(1).max(5).optional(),
    rating: z.number().int().min(1).max(5).optional(),
    reviewText: z.string().trim().max(1000).optional(),
    comment: z.string().trim().max(1000).optional(),
  })
  .strict()
  .refine(
    (data) => data.ratingValue !== undefined || data.rating !== undefined,
    {
      message: 'Rating score between 1 and 5 is required.',
      path: ['ratingValue'],
    },
  );

