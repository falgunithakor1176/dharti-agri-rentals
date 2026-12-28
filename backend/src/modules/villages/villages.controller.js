export function createVillagesController({ villagesService }) {
  return {
    async lookup(_req, res) {
      res.status(200).json({ villages: await villagesService.lookupVillages() });
    },
    async list(req, res) {
      res.status(200).json(await villagesService.listVillages(req.validatedQuery));
    },
    async mapSummary(req, res) {
      res.status(200).json(await villagesService.getMapSummary(req.validatedQuery));
    },
    async getById(req, res) {
      res.status(200).json({ village: await villagesService.getVillageById(req.validatedParams.id) });
    },
    async create(req, res) {
      res.status(201).json({ village: await villagesService.createVillage(req.validatedBody, req.auth.userId) });
    },
    async update(req, res) {
      res.status(200).json({
        village: await villagesService.updateVillage(req.validatedParams.id, req.validatedBody, req.auth.userId),
      });
    },
    async deactivate(req, res) {
      res.status(200).json({
        village: await villagesService.deactivateVillage(
          req.validatedParams.id,
          req.validatedBody?.reason,
          req.auth.userId
        ),
      });
    },
    async reactivate(req, res) {
      res.status(200).json({
        village: await villagesService.reactivateVillage(req.validatedParams.id, req.auth.userId),
      });
    },
  };
}
