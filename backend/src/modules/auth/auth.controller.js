import { getRefreshCookieOptions } from '../../utils/tokens.js';
import { ForbiddenError } from '../../utils/errors.js';

function assertTrustedOrigin(req, env) {
  const secFetchSite = req.get('sec-fetch-site');
  if (secFetchSite === 'cross-site') {
    throw new ForbiddenError('Cross-site request blocked', 'CSRF_ORIGIN_BLOCKED');
  }
  const origin = req.headers.origin;
  if (!origin) return;
  if (!env.corsOrigins.includes(origin)) {
    throw new ForbiddenError('Untrusted request origin', 'CSRF_ORIGIN_BLOCKED');
  }
}

export function createAuthController({ authService, env }) {
  return {
    async register(req, res) {
      const { fullName, phone, villageName, password, preferredLanguage } = req.validatedBody;
      const farmer = await authService.registerFarmer({
        fullName,
        phone,
        villageName,
        password,
        preferredLanguage,
        ipAddress: req.ip || null,
        userAgent: req.get('user-agent') || null,
      });

      res.status(201).json({
        user: farmer,
        message: 'Farmer account created successfully. You can sign in now.',
      });
    },

    async login(req, res) {
      const { phone, password, deviceLabel } = req.validatedBody;
      const result = await authService.login({
        phone,
        password,
        deviceLabel: deviceLabel || null,
        ipAddress: req.ip || null,
        userAgent: req.get('user-agent') || null,
      });

      res.cookie(
        env.REFRESH_COOKIE_NAME,
        result.refreshToken,
        getRefreshCookieOptions(env, result.refreshExpiresAt)
      );

      res.status(200).json({
        accessToken: result.accessToken,
        user: result.user,
      });
    },

    async changePassword(req, res) {
      const { currentPassword, newPassword } = req.validatedBody;
      const result = await authService.changePassword({
        userId: req.auth.userId,
        currentPassword,
        newPassword,
        deviceLabel: req.get('user-agent')?.slice(0, 80) || null,
        ipAddress: req.ip || null,
        userAgent: req.get('user-agent') || null,
      });

      res.cookie(
        env.REFRESH_COOKIE_NAME,
        result.refreshToken,
        getRefreshCookieOptions(env, result.refreshExpiresAt)
      );

      res.status(200).json({
        accessToken: result.accessToken,
        user: result.user,
      });
    },

    async refresh(req, res) {
      assertTrustedOrigin(req, env);
      const rawRefreshToken = req.cookies?.[env.REFRESH_COOKIE_NAME];

      try {
        const result = await authService.refresh({
          rawRefreshToken,
          ipAddress: req.ip || null,
          userAgent: req.get('user-agent') || null,
        });

        res.cookie(
          env.REFRESH_COOKIE_NAME,
          result.refreshToken,
          getRefreshCookieOptions(env, result.refreshExpiresAt)
        );

        res.status(200).json({
          accessToken: result.accessToken,
          user: result.user,
        });
      } catch (err) {
        res.clearCookie(env.REFRESH_COOKIE_NAME, getRefreshCookieOptions(env));
        throw err;
      }
    },

    async logout(req, res) {
      assertTrustedOrigin(req, env);
      const rawRefreshToken = req.cookies?.[env.REFRESH_COOKIE_NAME];
      await authService.logout({
        rawRefreshToken,
        ipAddress: req.ip || null,
        userAgent: req.get('user-agent') || null,
      });

      res.clearCookie(env.REFRESH_COOKIE_NAME, getRefreshCookieOptions(env));
      res.status(200).json({ ok: true });
    },

    async me(req, res) {
      res.status(200).json({
        user: {
          id: String(req.auth.userId),
          fullName: req.auth.fullName,
          phone: req.auth.phone,
          email: req.auth.email,
          preferredLanguage: req.auth.preferredLanguage,
          mustChangePassword: Boolean(req.auth.mustChangePassword),
          verificationStatus: req.auth.verificationStatus,
          villageName: req.auth.villageName || null,
          roles: req.auth.roles,
          permissions: req.auth.permissions,
        },
      });
    },
  };
}
