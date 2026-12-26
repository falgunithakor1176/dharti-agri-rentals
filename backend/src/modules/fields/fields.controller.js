export function createFieldsController({ fieldsService }) {
  return {
    async mapPins(req, res) {
      res.status(200).json(await fieldsService.getMapPins(req.validatedQuery));
    },
    async listByFarmer(req, res) {
      const fields = await fieldsService.listByFarmer(
        req.validatedParams.farmerId,
        req.validatedQuery.status
      );
      res.status(200).json({ fields });
    },
    async createForFarmer(req, res) {
      const field = await fieldsService.createField(
        req.validatedParams.farmerId,
        req.validatedBody,
        req.auth.userId
      );
      res.status(201).json({ field });
    },
    async getById(req, res) {
      res.status(200).json({ field: await fieldsService.getFieldById(req.validatedParams.fieldId) });
    },
    async update(req, res) {
      res.status(200).json({
        field: await fieldsService.updateField(
          req.validatedParams.fieldId,
          req.validatedBody,
          req.auth.userId
        ),
      });
    },
    async deactivate(req, res) {
      res.status(200).json({
        field: await fieldsService.deactivateField(
          req.validatedParams.fieldId,
          req.validatedBody?.reason,
          req.auth.userId
        ),
      });
    },
    async reactivate(req, res) {
      res.status(200).json({
        field: await fieldsService.reactivateField(req.validatedParams.fieldId, req.auth.userId),
      });
    },
  };
}
