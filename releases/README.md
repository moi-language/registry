# Reviewed releases

Add a directory such as `000001-demo.math-1.0.0/` with an `mpkg.yaml`
and its top-level exported `.moi` files. Use a fixed-width ascending number.
The manifest must specify the package in `rootPackage`, its exact `version`
and `sourceDir: "."`. Declare dependencies in YAML. Earlier releases supply
the dependencies of later ones. Review ownership and source changes before
merging. Keep existing directories immutable. Append a line such as
`demo.math 1.0.0` to `withdrawn` to exclude a version from new resolutions.
Keep older files available to existing lockfiles.
