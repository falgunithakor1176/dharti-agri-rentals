export function createFarmersController({ farmersService }) {
  return {
    async me(req, res) {
      res.status(200).json(await farmersService.getMyProfile(req.auth.userId));
    },
    async myFields(req, res) {
      res.status(200).json(await farmersService.getMyFields(req.auth.userId, req.validatedQuery.status));
    },
    async unlinkedUsers(req, res) {
      res.status(200).json(await farmersService.listUnlinkedUsers(req.validatedQuery));
    },
    async duplicateCheck(req, res) {
      res.status(200).json(await farmersService.checkDuplicates(req.validatedBody));
    },
    async list(req, res) {
      res.status(200).json(await farmersService.listFarmers(req.validatedQuery));
    },
    async getById(req, res) {
      res.status(200).json({ farmer: await farmersService.getFarmerById(req.validatedParams.id) });
    },
    async create(req, res) {
      res.status(201).json({ farmer: await farmersService.createFarmer(req.validatedBody, req.auth.userId) });
    },
    async createFromUser(req, res) {
      res.status(201).json({
        farmer: await farmersService.createFarmerFromUser(req.validatedBody, req.auth.userId),
      });
    },
    async update(req, res) {
      res.status(200).json({
        farmer: await farmersService.updateFarmer(
          req.validatedParams.id,
          req.validatedBody,
          req.auth.userId
        ),
      });
    },
    async linkUser(req, res) {
      res.status(200).json({
        farmer: await farmersService.linkUser(
          { farmerId: req.validatedParams.id, ...req.validatedBody },
          req.auth.userId
        ),
      });
    },
    async unlinkUser(req, res) {
      res.status(200).json({
        farmer: await farmersService.unlinkUser(
          { farmerId: req.validatedParams.id, reason: req.validatedBody.reason },
          req.auth.userId
        ),
      });
    },
    async deactivate(req, res) {
      res.status(200).json({
        farmer: await farmersService.deactivateFarmer(
          req.validatedParams.id,
          req.validatedBody?.reason,
          req.auth.userId
        ),
      });
    },
    async reactivate(req, res) {
      res.status(200).json({
        farmer: await farmersService.reactivateFarmer(req.validatedParams.id, req.auth.userId),
      });
    },
  };
}
