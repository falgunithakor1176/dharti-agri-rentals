import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { changePasswordSchema, demoLoginSchema, loginSchema, registerFarmerSchema, updatePreferencesSchema } from './auth.schemas.js';

export function createAuthRouter({
  authController,
  authenticate,
  authLimiter,
  refreshLimiter = authLimiter,
}) {
  const router = Router();

  router.post('/register', authLimiter, validate({ body: registerFarmerSchema }), authController.register);
  router.post('/login', authLimiter, validate({ body: loginSchema }), authController.login);
  router.get('/demo-accounts', authController.demoAccounts);
  router.post('/demo-login', authLimiter, validate({ body: demoLoginSchema }), authController.demoLogin);
  router.post('/refresh', refreshLimiter, authController.refresh);
  router.post('/logout', authController.logout);
  router.get('/me', authenticate, authController.me);
  router.patch('/me/preferences', authenticate, validate({ body: updatePreferencesSchema }), authController.updatePreferences);
  router.post(
    '/change-password',
    authLimiter,
    authenticate,
    validate({ body: changePasswordSchema }),
    authController.changePassword
  );

  return router;
}
