
DROP POLICY IF EXISTS "Authenticated can read roles" ON public.user_roles;

CREATE POLICY "Users read own roles and admins read all"
  ON public.user_roles
  FOR SELECT
  TO authenticated
  USING (
    user_id = (select auth.uid())
    OR (select public.has_role((select auth.uid()), 'admin'::public.app_role))
  );
