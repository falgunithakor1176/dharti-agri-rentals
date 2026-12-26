export function createUsersController({ usersService }) {
  return {
    async list(req, res) {
      const result = await usersService.getAllUsers(req.validatedQuery || {});
      res.status(200).json(result);
    },

    async listRoles(_req, res) {
      const roles = await usersService.getAllRoles();
      res.status(200).json({ roles });
    },

    async create(req, res) {
      const result = await usersService.createUser({
        ...req.validatedBody,
        actorUserId: req.auth.userId,
        ipAddress: req.ip || null,
        userAgent: req.get('user-agent') || null,
      });
      res.status(201).json(result);
    },

    async resetPassword(req, res) {
      const result = await usersService.resetUserPassword({
        targetUserId: req.validatedParams.id,
        actorUserId: req.auth.userId,
        ipAddress: req.ip || null,
        userAgent: req.get('user-agent') || null,
      });
      res.status(200).json(result);
    },

    async verify(req, res) {
      const user = await usersService.verifyFarmer({
        targetUserId: req.validatedParams.id,
        actorUserId: req.auth.userId,
        ipAddress: req.ip || null,
        userAgent: req.get('user-agent') || null,
      });
      res.status(200).json({ user });
    },

    async deactivate(req, res) {
      const user = await usersService.deactivateUser({
        targetUserId: req.validatedParams.id,
        actorUserId: req.auth.userId,
        ipAddress: req.ip || null,
        userAgent: req.get('user-agent') || null,
      });
      res.status(200).json({ user });
    },

    async reactivate(req, res) {
      const user = await usersService.reactivateUser({
        targetUserId: req.validatedParams.id,
        actorUserId: req.auth.userId,
        ipAddress: req.ip || null,
        userAgent: req.get('user-agent') || null,
      });
      res.status(200).json({ user });
    },
  };
}
